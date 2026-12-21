import { expect, test, type Page } from '@playwright/test';

import { CHAT_ID } from './mock-api';
import {
  AUTH_FILE,
  THEMES,
  expandSidebar,
  expectNoA11yViolations,
  setTheme,
  signedInMocks,
} from './helpers';

test.use({ storageState: AUTH_FILE });

const ROUTES = [
  '/model-library',
  '/active-models',
  '/chat',
  `/chat/${CHAT_ID}`,
  '/profile',
  '/request-model',
  '/',
];

async function open(page: Page, route: string) {
  await page.goto(route);
  await expect(page.locator('main')).toBeVisible();
}

for (const theme of THEMES) {
  test.describe(`signed in (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await setTheme(page, theme);
      await signedInMocks(page);
    });

    for (const route of ROUTES) {
      test(`axe: ${route}`, async ({ page }, testInfo) => {
        await open(page, route);
        await expectNoA11yViolations(page, testInfo, `${route} (${theme})`);
      });
    }

    test('axe: expanded sidebar with account menu open', async ({
      page,
      baseURL,
    }, testInfo) => {
      await expandSidebar(page, baseURL!);
      await open(page, '/chat');
      await expect(
        page.getByRole('navigation', { name: 'Main' }),
      ).toBeVisible();
      await expectNoA11yViolations(
        page,
        testInfo,
        `expanded sidebar (${theme})`,
      );
      await page.getByRole('button', { name: /^Account menu/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expectNoA11yViolations(
        page,
        testInfo,
        `sidebar account menu (${theme})`,
      );
    });

    test('axe: chat model selector open', async ({ page }, testInfo) => {
      await open(page, '/chat');
      await page.getByRole('button', { name: /Model:/ }).click();
      await expect(page.getByRole('menuitemradio').first()).toBeVisible();
      await expectNoA11yViolations(page, testInfo, `model selector (${theme})`);
    });

    test('axe: model library filters and launch dialog', async ({
      page,
    }, testInfo) => {
      await open(page, '/model-library');
      await page.getByRole('button', { name: /^Filters/ }).click();
      await expect(page.getByRole('dialog', { name: 'Filters' })).toBeVisible();
      await expectNoA11yViolations(
        page,
        testInfo,
        `filters popover (${theme})`,
      );
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Filters' })).toBeHidden();

      await page
        .getByRole('button', { name: /^Run Now/ })
        .first()
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoA11yViolations(page, testInfo, `launch dialog (${theme})`);
    });

    test('axe: active model dialogs, logs and error toast', async ({
      page,
    }, testInfo) => {
      await open(page, '/active-models');
      const name = 'Qwen3 8B';

      await page.getByRole('button', { name: `API for ${name}` }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoA11yViolations(page, testInfo, `API dialog (${theme})`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: `Share ${name}` }).click();
      const share = page.getByRole('dialog');
      await expect(share).toBeVisible();
      await share.getByRole('combobox').fill('a');
      await expect(page.getByRole('option').first()).toBeVisible();
      await expectNoA11yViolations(
        page,
        testInfo,
        `share dialog with suggestions (${theme})`,
      );
      await page.keyboard.press('Escape'); // closes the suggestions
      await page.keyboard.press('Escape'); // closes the dialog

      await page.getByRole('button', { name: `Logs for ${name}` }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(
        page.getByText('WARNING: disk space is low').first(),
      ).toBeVisible();
      await expectNoA11yViolations(page, testInfo, `logs panel (${theme})`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: `Stop ${name}` }).click();
      const confirm = page.getByRole('alertdialog');
      await expect(confirm).toBeVisible();
      await expectNoA11yViolations(
        page,
        testInfo,
        `stop confirmation (${theme})`,
      );
      await confirm.getByRole('button', { name: /^Stop/ }).click();
      await expect(page.getByText(`Couldn't stop ${name}`)).toBeVisible();
      await expectNoA11yViolations(page, testInfo, `error toast (${theme})`);
    });
  });
}

test.describe('keyboard (signed in)', () => {
  test.beforeEach(async ({ page }) => signedInMocks(page));

  for (const route of ['/model-library', '/chat']) {
    test(`skip link is first and moves focus to <main> on ${route}`, async ({
      page,
    }) => {
      await open(page, route);
      await page.keyboard.press('Tab');
      const skip = page.getByRole('link', { name: /skip to main content/i });
      await expect(skip).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();
    });
  }

  test('a saved chat uses its title', async ({ page }) => {
    await open(page, `/chat/${CHAT_ID}`);
    await expect(page).toHaveTitle('Model comparison | LLM Hub');
  });
});
