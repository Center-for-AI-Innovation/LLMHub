import { expect, test } from '@playwright/test';

import { THEMES, expectNoA11yViolations, setTheme } from './helpers';

// Signed out. /callback redirects to /login once its client code runs, so the
// scan covers whichever page it settles on.
const ROUTES = ['/', '/request-model', '/login', '/register', '/callback'];

for (const theme of THEMES) {
  test.describe(`signed out (${theme})`, () => {
    for (const route of ROUTES) {
      test(`axe: ${route}`, async ({ page }, testInfo) => {
        await setTheme(page, theme);
        await page.goto(route);
        await expect(page.locator('main')).toBeVisible();
        await expectNoA11yViolations(page, testInfo, `${route} (${theme})`);
      });
    }

    test('axe: request form showing errors', async ({ page }, testInfo) => {
      await setTheme(page, theme);
      await page.goto('/request-model');
      await page.getByRole('button', { name: /submit/i }).click();
      await expect(
        page.getByText(/required|at least|must/i).first(),
      ).toBeVisible();
      await expectNoA11yViolations(
        page,
        testInfo,
        `request form errors (${theme})`,
      );
    });
  });
}

test.describe('keyboard', () => {
  for (const route of ['/', '/request-model', '/login']) {
    test(`skip link is first and moves focus to <main> on ${route}`, async ({
      page,
    }) => {
      await page.goto(route);
      await expect(page.locator('main')).toBeVisible();
      await page.keyboard.press('Tab');
      const skip = page.getByRole('link', { name: /skip to (main )?content/i });
      await expect(skip).toBeFocused();
      await expect(skip).toBeVisible(); // visible on focus
      await page.keyboard.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();
    });
  }

  test('each route has a distinct title, announced on client-side navigation', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('LLM Hub');
    await page.getByRole('link', { name: 'Request Your Model' }).click();
    await expect(page).toHaveURL(/\/request-model$/);
    await expect(page).toHaveTitle('Request a Model | LLM Hub');
    const announcer = page.locator('next-route-announcer');
    await expect
      .poll(() =>
        announcer.evaluate(
          (el) =>
            el.shadowRoot?.querySelector('[aria-live]')?.textContent ?? '',
        ),
      )
      .toBe('Request a Model | LLM Hub');
  });
});
