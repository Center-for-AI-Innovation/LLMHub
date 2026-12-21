import { defineConfig, devices } from '@playwright/test';

/**
 * Accessibility and contrast suite (see #219).
 *
 * By default it builds and serves the production app (`pnpm build && pnpm start`)
 * on PORT (3100), because dev mode adds overlays and behaves differently.
 * The server needs Postgres (POSTGRES_URL) and email/password sign-in, so
 * CILogon must be off. Set PLAYWRIGHT_BASE_URL to test a server that is
 * already running instead.
 */
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3100);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;
// e.g. PLAYWRIGHT_CHANNEL=chrome to use installed Google Chrome instead of
// Playwright's own Chromium build.
const channel = process.env.PLAYWRIGHT_CHANNEL;
const chrome = { ...devices['Desktop Chrome'], ...(channel && { channel }) };

export default defineConfig({
  testDir: './tests',
  testMatch: ['contrast/**/*.spec.ts', 'a11y/**/*.spec.ts'],
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: 'a11y/auth.setup.ts', use: chrome },
    {
      name: 'contrast',
      testMatch: 'contrast/**/*.spec.ts',
      use: chrome,
    },
    {
      name: 'desktop',
      testMatch: [
        'a11y/public.spec.ts',
        'a11y/signed-in.spec.ts',
        'a11y/layout.spec.ts',
      ],
      dependencies: ['setup'],
      use: chrome,
    },
    {
      name: 'iphone-13',
      testMatch: 'a11y/mobile.spec.ts',
      dependencies: ['setup'],
      // WebKit, like Safari on the phone. A11Y_IPHONE_CHROMIUM=1 keeps the
      // iPhone viewport and touch but uses Chromium, if WebKit isn't installed.
      use: {
        ...devices['iPhone 13'],
        ...(process.env.A11Y_IPHONE_CHROMIUM === '1' && {
          browserName: 'chromium' as const,
          ...(channel && { channel }),
        }),
      },
    },
    {
      name: 'narrow-320',
      testMatch: 'a11y/mobile.spec.ts',
      dependencies: ['setup'],
      use: { ...chrome, viewport: { width: 320, height: 640 } },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        // next build, not pnpm build: that runs the migrations, and the
        // contrast check (CI) runs with no database. The signed-in a11y specs
        // need a migrated database: run `pnpm db:migrate` first.
        command: `pnpm exec next build && pnpm exec next start --port ${PORT}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 10 * 60_000,
        env: {
          // Auth must trust this origin, not the developer's usual one.
          BETTER_AUTH_URL: baseURL,
          // Serve /contrast-harness from the production build.
          ENABLE_DEV_HARNESS: '1',
        },
      },
});
