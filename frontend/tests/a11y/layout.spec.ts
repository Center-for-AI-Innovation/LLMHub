import { expect, test, type Page } from '@playwright/test';

import { AUTH_FILE, signedInMocks } from './helpers';
import { CHAT_ID } from './mock-api';

/**
 * Layout checks the audit left for runtime (§8): text spacing (1.4.12) and
 * reflow at 320px (1.4.10) for the logs sheet, API dialog and markdown tables.
 */

test.use({ storageState: AUTH_FILE });
test.beforeEach(async ({ page }) => signedInMocks(page));

/** WCAG 1.4.12's override values, applied to everything. */
const TEXT_SPACING_CSS = `
  * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
  p { margin-bottom: 2em !important; }
`;

/** Buttons, links and chips whose text no longer fits their box. */
async function clippedControls(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const candidates = document.querySelectorAll<HTMLElement>(
      'main button, main a, main [data-slot=badge], main .rounded-full',
    );
    for (const el of candidates) {
      if (!el.offsetParent || !el.textContent?.trim()) continue;
      const style = getComputedStyle(el);
      const clips =
        style.overflow !== 'visible' || style.textOverflow === 'ellipsis';
      const overflowX = el.scrollWidth - el.clientWidth > 1;
      const overflowY = el.scrollHeight - el.clientHeight > 1;
      if ((overflowX || overflowY) && clips) {
        out.push(
          `${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 40)}" ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`,
        );
      }
    }
    return out;
  });
}

test.describe('text spacing override (1.4.12)', () => {
  test.skip(
    ({ viewport }) => (viewport?.width ?? 0) < 768,
    'desktop layout only',
  );

  for (const route of [
    '/model-library',
    '/active-models',
    `/chat/${CHAT_ID}`,
  ]) {
    test(`no clipped buttons or chips on ${route}`, async ({ page }) => {
      await page.goto(route);
      await expect(page.locator('main')).toBeVisible();
      await page.addStyleTag({ content: TEXT_SPACING_CSS });
      await page.waitForTimeout(300);
      const clipped = await clippedControls(page);
      expect(clipped, clipped.join('\n')).toEqual([]);
    });
  }
});

test.describe('reflow at 320px (1.4.10)', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  /**
   * The element fits the viewport width (its own content may scroll). Polls,
   * because sheets slide in from off-screen.
   */
  async function expectFitsWidth(page: Page, selector: string) {
    const el = page.locator(selector).first();
    await expect(el).toBeVisible();
    await expect
      .poll(
        async () => {
          const box = await el.boundingBox();
          return box ? box.x >= -1 && box.x + box.width <= 321 : false;
        },
        { message: `${selector} overflows the 320px viewport` },
      )
      .toBe(true);
  }

  test('logs sheet', async ({ page }) => {
    await page.goto('/active-models');
    await page.getByRole('button', { name: 'Logs for Qwen3 8B' }).click();
    await expect(
      page.getByText('WARNING: disk space is low').first(),
    ).toBeVisible();
    await expectFitsWidth(page, '[role=dialog]');
  });

  test('API dialog code samples', async ({ page }) => {
    await page.goto('/active-models');
    await page.getByRole('button', { name: 'API for Qwen3 8B' }).click();
    const sample = page.getByRole('region', { name: /code sample/ });
    await expect(sample).toBeVisible();
    await expectFitsWidth(page, '[role=dialog]');
    // Code may scroll sideways inside its own region (allowed for code), and
    // that region is keyboard-focusable.
    await expectFitsWidth(page, '[role=region][aria-label$="code sample"]');
    await expect(sample).toHaveAttribute('tabindex', '0');
  });

  test('markdown table in a chat reply', async ({ page }) => {
    await page.goto(`/chat/${CHAT_ID}`);
    const table = page.getByRole('region', { name: /table/i }).first();
    await expect(table).toBeVisible();
    await expectFitsWidth(page, 'article[data-role=assistant] [role=region]');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, 'page scrolls horizontally').toBeLessThanOrEqual(1);
  });
});
