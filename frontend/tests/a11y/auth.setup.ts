import { writeFileSync } from 'node:fs';

import { expect, test as setup } from '@playwright/test';

import { AUTH_FILE, TEST_USER, USER_FILE } from './helpers';

/**
 * Signs in a throwaway email/password account and saves the session for the
 * signed-in projects. Creates the account on first run. Needs email/password
 * sign-in, so CILogon must be off (CILOGON_CLIENT_ID unset), as in local
 * development and CI.
 */
setup('sign in test user', async ({ page, baseURL }) => {
  const headers = { Origin: baseURL ?? '' };
  let res = await page.request.post('/api/auth/sign-in/email', {
    headers,
    data: { email: TEST_USER.email, password: TEST_USER.password },
  });
  if (!res.ok()) {
    res = await page.request.post('/api/auth/sign-up/email', {
      headers,
      data: {
        email: TEST_USER.email,
        password: TEST_USER.password,
        name: TEST_USER.name,
      },
    });
  }
  expect(
    res.ok(),
    `sign-in/sign-up failed: ${res.status()} ${await res.text()}`,
  ).toBeTruthy();

  const session = await (
    await page.request.get('/api/auth/get-session', { headers })
  ).json();
  expect(session?.user?.email).toBe(TEST_USER.email);
  await page.context().storageState({ path: AUTH_FILE });
  const { id, name, email } = session.user;
  writeFileSync(USER_FILE, JSON.stringify({ id, name, email }));
});
