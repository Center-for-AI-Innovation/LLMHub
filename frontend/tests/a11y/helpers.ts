import { readFileSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

import {
  MEASURABLE_REASONS,
  measureTextOverBackground,
} from './gradient-contrast';
import { mockApi } from './mock-api';

export const AUTH_FILE = 'playwright/.auth/user.json';
/** The signed-in user (id, name, email), saved by auth.setup.ts. */
export const USER_FILE = 'playwright/.auth/user-info.json';

/** A local test account, created by auth.setup.ts. Override with env vars. */
export const TEST_USER = {
  email: process.env.A11Y_TEST_EMAIL ?? 'a11y-test@example.test',
  password: process.env.A11Y_TEST_PASSWORD ?? 'a11y-test-password-1',
  name: process.env.A11Y_TEST_NAME ?? 'Ally Tester',
};

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Set the theme before the page's scripts run (next-themes reads localStorage). */
export async function setTheme(page: Page, theme: Theme) {
  await page.addInitScript(
    (value) => window.localStorage.setItem('theme', value),
    theme,
  );
}

/** Start the desktop sidebar expanded (the layouts read this cookie). */
export async function expandSidebar(page: Page, baseURL: string) {
  await page
    .context()
    .addCookies([{ name: 'sidebar:state', value: 'true', url: baseURL }]);
}

/** Mock the backend APIs for the signed-in user. */
export async function signedInMocks(page: Page) {
  const user = JSON.parse(readFileSync(USER_FILE, 'utf8')) as {
    id: string;
    name: string;
    email: string;
  };
  await mockApi(page, user);
}

type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>;

function describe(results: AxeResults['violations']): string[] {
  return results.flatMap((rule) =>
    rule.nodes.map((node) => {
      const data = node.any[0]?.data as
        | {
            fgColor?: string;
            bgColor?: string;
            contrastRatio?: number;
            expectedContrastRatio?: string;
            messageKey?: string;
          }
        | undefined;
      const detail =
        rule.id === 'color-contrast' && data?.contrastRatio
          ? `${data.fgColor} on ${data.bgColor} = ${data.contrastRatio}:1 (needs ${data.expectedContrastRatio})`
          : (data?.messageKey ??
            node.failureSummary?.split('\n').slice(1).join(' ').trim());
      return `${rule.id} [${rule.impact}] ${node.target.join(' ')}: ${detail}`;
    }),
  );
}

/**
 * Run axe with the WCAG 2.1 A/AA tags and fail on any violation.
 *
 * Contrast results axe could not decide ("incomplete") are handled in two ways:
 * - text over a gradient or image is measured against the pixels behind it
 *   (gradient-contrast.ts) and fails below 4.5:1 (3:1 for large text);
 * - anything else (overlapping elements, very short text) and anything that
 *   could not be measured is logged and attached to the report. Set
 *   A11Y_STRICT_CONTRAST=1 to fail on those as well.
 */
export async function expectNoA11yViolations(
  page: Page,
  testInfo: TestInfo,
  label: string,
) {
  // Let entrance animations (framer-motion, Radix) settle so colors are final.
  await page.waitForTimeout(400);
  const results = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    // Dev-only overlays that are not part of the app.
    .exclude('nextjs-portal')
    .exclude('#react-scan-root')
    .analyze();

  // While a Radix menu, popover or dialog is open, Radix traps focus inside it
  // and hides the rest of the page with aria-hidden (marking each hidden root
  // data-aria-hidden="true") and pointer-events: none. Controls there can't be
  // reached, but axe can't see the focus trap and reports aria-hidden-focus.
  // Drop only those nodes; aria-hidden-focus anywhere else still fails.
  for (const rule of results.violations.filter(
    (r) => r.id === 'aria-hidden-focus',
  )) {
    const kept = [];
    for (const node of rule.nodes) {
      const selector = node.target.at(-1) as string;
      const hiddenByRadix = await page
        .locator(selector)
        .first()
        .evaluate((el) => Boolean(el.closest('[data-aria-hidden="true"]')))
        .catch(() => false);
      if (!hiddenByRadix) kept.push(node);
    }
    rule.nodes = kept;
  }
  results.violations = results.violations.filter((r) => r.nodes.length > 0);

  const incomplete = results.incomplete.filter(
    (r) => r.id === 'color-contrast',
  );
  const reasonOf = (node: AxeResults['incomplete'][number]['nodes'][number]) =>
    (node.any[0]?.data as { messageKey?: string } | undefined)?.messageKey ??
    '';
  const nodes = incomplete.flatMap((r) => r.nodes);

  // Text behind an open Radix modal is hidden from everyone (and dimmed by the
  // overlay); the scan with nothing open covers it.
  const visible = [];
  for (const node of nodes) {
    const behindModal = await page
      .locator(node.target.at(-1) as string)
      .first()
      .evaluate((el) => Boolean(el.closest('[data-aria-hidden="true"]')))
      .catch(() => false);
    if (!behindModal) visible.push(node);
  }

  const measurable = visible.filter((n) => MEASURABLE_REASONS.has(reasonOf(n)));
  const measured = await measureTextOverBackground(
    page,
    measurable.map((n) => n.target.at(-1) as string),
  );
  const contrastFailures: string[] = [];
  const unverified = visible
    .filter((n) => !MEASURABLE_REASONS.has(reasonOf(n)))
    .map((n) => `${n.target.join(' ')}: ${reasonOf(n) || 'unknown'}`);
  for (const m of measured) {
    if ('error' in m)
      unverified.push(`${m.target}: could not measure (${m.error})`);
    else if (!m.ok)
      contrastFailures.push(
        `color-contrast (measured over gradient) ${m.target}: ${m.fg} on ${m.worstBg} = ${m.ratio}:1 (needs ${m.required}:1)`,
      );
  }

  if (unverified.length) {
    await testInfo.attach(`${label} — unverified contrast`, {
      body: unverified.join('\n'),
      contentType: 'text/plain',
    });
    console.log(
      `[${label}] ${unverified.length} contrast result(s) not verified:\n  ${unverified.join('\n  ')}`,
    );
  }

  const failures = [...describe(results.violations), ...contrastFailures];
  expect(failures, `${label}:\n${failures.join('\n')}`).toEqual([]);
  if (process.env.A11Y_STRICT_CONTRAST === '1') {
    expect(
      unverified,
      `${label} — unverified contrast:\n${unverified.join('\n')}`,
    ).toEqual([]);
  }
}
