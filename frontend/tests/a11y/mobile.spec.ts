import { expect, test } from '@playwright/test';

import { AUTH_FILE, expectNoA11yViolations, signedInMocks } from './helpers';

/** No horizontal scrolling: content reflows to the viewport width (1.4.10). */
async function expectNoHorizontalScroll(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, 'page scrolls horizontally').toBeLessThanOrEqual(1);
}

test.describe('signed out', () => {
  for (const route of ['/', '/request-model', '/login', '/register']) {
    test(`reflows and passes axe: ${route}`, async ({ page }, testInfo) => {
      await page.goto(route);
      await expect(page.locator('main')).toBeVisible();
      await expectNoHorizontalScroll(page);
      await expectNoA11yViolations(
        page,
        testInfo,
        `${route} (${testInfo.project.name})`,
      );
    });
  }

  test('navbar controls are reachable', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'LLM Hub' })).toBeVisible();
    await expect(page.getByRole('button', { name: /theme/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
  });
});

test.describe('signed in', () => {
  test.use({ storageState: AUTH_FILE });
  test.beforeEach(async ({ page }) => signedInMocks(page));

  test('navigation opens from the menu button', async ({ page }, testInfo) => {
    await page.goto('/model-library');
    const toggle = page
      .getByRole('button', { name: 'Toggle navigation' })
      .first();
    await expect(toggle).toBeVisible();
    await toggle.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByRole('link', { name: 'Active Models' }),
    ).toBeVisible();
    await expectNoA11yViolations(
      page,
      testInfo,
      `mobile navigation (${testInfo.project.name})`,
    );
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  for (const route of [
    '/model-library',
    '/active-models',
    '/chat',
    '/profile',
  ]) {
    test(`reflows and passes axe: ${route}`, async ({ page }, testInfo) => {
      await page.goto(route);
      await expect(page.locator('main')).toBeVisible();
      await expectNoHorizontalScroll(page);
      await expectNoA11yViolations(
        page,
        testInfo,
        `${route} (${testInfo.project.name})`,
      );
    });
  }
});
