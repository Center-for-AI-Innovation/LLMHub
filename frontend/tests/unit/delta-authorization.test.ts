import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { resetOauthMapfileCacheForTests } from '@/lib/auth/oauth-mapfile';

const database = vi.hoisted(() => ({
  user: [] as Record<string, unknown>[],
  account: [] as Record<string, unknown>[],
  session: [] as Record<string, unknown>[],
  verification: [] as Record<string, unknown>[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/db/queries', () => ({
  claimPendingDeploymentInvitesForUser: async () => 0,
}));
vi.mock('better-auth/adapters/drizzle', async () => {
  const { memoryAdapter } = await import('better-auth/adapters/memory');
  return { drizzleAdapter: () => memoryAdapter(database) };
});

const appURL = 'http://localhost:3000';
const issuer = 'https://cilogon.example';
const allowedEppn = 'allowed@ncsa.example';
const serviceEppn = 'svcllmhuballowed@ncsa.example';
const subject = 'https://cilogon.example/users/1';
let auth: typeof import('@/app/(auth)/auth').betterAuthInstance;
let dir: string;

beforeAll(async () => {
  vi.stubEnv('CILOGON_CLIENT_ID', 'test-client');
  vi.stubEnv('CILOGON_CLIENT_SECRET', 'test-client-secret');
  vi.stubEnv(
    'CILOGON_DISCOVERY_URL',
    `${issuer}/.well-known/openid-configuration`,
  );
  vi.stubEnv('BETTER_AUTH_URL', appURL);
  vi.stubEnv('BETTER_AUTH_SECRET', 'a-long-better-auth-test-secret-for-oauth');
  ({ betterAuthInstance: auth } = await import('@/app/(auth)/auth'));
});

afterAll(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  for (const rows of Object.values(database)) rows.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'delta-auth-'));
  const mapfile = join(dir, 'oauth-mapfile');
  writeFileSync(
    mapfile,
    `"${allowedEppn}" allowed\n"${serviceEppn}" svcllmhuballowed\n`,
  );
  process.env.OAUTH_MAPFILE_PATH = mapfile;
});

const originalMapfilePath = process.env.OAUTH_MAPFILE_PATH;

afterEach(() => {
  if (originalMapfilePath === undefined) {
    delete process.env.OAUTH_MAPFILE_PATH;
  } else {
    process.env.OAUTH_MAPFILE_PATH = originalMapfilePath;
  }
  resetOauthMapfileCacheForTests();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function signIn(eppn?: string, email = 'mail@example.org') {
  const profile = Buffer.from(
    JSON.stringify({
      sub: subject,
      email,
      email_verified: true,
      eppn,
    }),
  ).toString('base64url');

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === '/.well-known/openid-configuration') {
        return Response.json({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          userinfo_endpoint: `${issuer}/userinfo`,
        });
      }
      if (url.pathname === '/token') {
        return Response.json({
          access_token: 'test-access-token',
          token_type: 'Bearer',
          id_token: `eyJhbGciOiJSUzI1NiJ9.${profile}.test-signature`,
        });
      }
      throw new Error(`Unexpected fetch to ${url}`);
    }),
  );

  const start = await auth.handler(
    new Request(`${appURL}/api/auth/sign-in/oauth2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: appURL },
      body: JSON.stringify({ providerId: 'cilogon', callbackURL: appURL }),
    }),
  );
  expect(start.status).toBe(200);
  const authorizationURL = new URL((await start.json()).url);
  expect(authorizationURL.searchParams.get('scope')?.split(' ')).toContain(
    'org.cilogon.userinfo',
  );

  const callback = new URL('/api/auth/oauth2/callback/cilogon', appURL);
  callback.searchParams.set('code', 'test-code');
  callback.searchParams.set(
    'state',
    authorizationURL.searchParams.get('state')!,
  );
  const cookie = start.headers.get('set-cookie')?.split(';')[0] ?? '';
  return auth.handler(new Request(callback, { headers: { Cookie: cookie } }));
}

describe('CILogon mapfile authorization', () => {
  it('authorizes first-time sign-in by ePPN and stores it on the user', async () => {
    const audit = vi.spyOn(console, 'info').mockImplementation(() => {});
    const response = await signIn(allowedEppn);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(appURL);
    expect(database.user).toMatchObject([
      { email: 'mail@example.org', eppn: allowedEppn },
    ]);
    expect(database.session).toHaveLength(1);
    const userId = database.user[0].id;
    const sessionId = database.session[0].id;
    expect(audit).toHaveBeenCalledWith(
      expect.stringContaining(
        JSON.stringify({
          event: 'auth.mapfile_allowed',
          user_id: userId,
          subject,
          eppn: allowedEppn,
        }).slice(1),
      ),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.stringContaining(
        JSON.stringify({
          event: 'auth.session_created',
          user_id: userId,
          session_id: sessionId,
          provider: 'cilogon',
        }).slice(1),
      ),
    );

    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('better-auth.session_token='));
    expect(cookie).toBeDefined();
    const logout = await auth.handler(
      new Request(`${appURL}/api/auth/sign-out`, {
        method: 'POST',
        headers: { Cookie: cookie!.split(';')[0], Origin: appURL },
      }),
    );
    expect(logout.status).toBe(200);
    expect(audit).toHaveBeenCalledWith(
      expect.stringContaining(
        JSON.stringify({
          event: 'auth.session_ended',
          user_id: userId,
          session_id: sessionId,
          reason: 'sign_out',
        }).slice(1),
      ),
    );
  });

  it('redirects a first-time refusal even when the email appears in the mapfile', async () => {
    const audit = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const response = await signIn('unlisted@ncsa.example', allowedEppn);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `${appURL}/api/auth/error?error=unauthorized`,
    );
    expect(database.user).toHaveLength(0);
    expect(database.session).toHaveLength(0);
    expect(audit).toHaveBeenCalledWith(
      expect.stringContaining(
        JSON.stringify({
          event: 'auth.mapfile_denied',
          authenticated: true,
          subject,
          eppn: 'unlisted@ncsa.example',
          reason: 'mapfile_check_failed',
        }).slice(1),
      ),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.stringContaining(
        '"event":"auth.sign_in_failed","provider":"cilogon","status":302',
      ),
    );
  });

  it('denies a returning login with a missing claim even if a stored ePPN is listed', async () => {
    expect((await signIn(allowedEppn)).headers.get('location')).toBe(appURL);
    const audit = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const response = await signIn();
    expect(response.status).toBe(302);
    const redirect = new URL(response.headers.get('location')!);
    expect(redirect.pathname).toBe('/api/auth/error');
    expect(redirect.searchParams.get('error')).toBe('access_denied');
    expect(database.session).toHaveLength(1);
    expect(audit).toHaveBeenCalledWith(
      expect.stringContaining(
        JSON.stringify({
          event: 'auth.mapfile_denied',
          authenticated: true,
          user_id: database.user[0].id,
          subject,
          eppn: null,
          reason: 'missing_eppn',
        }).slice(1),
      ),
    );
  });

  it('populates a returning user’s ePPN and rechecks the mapfile on later sign-ins', async () => {
    expect((await signIn(allowedEppn)).headers.get('location')).toBe(appURL);
    delete database.user[0].eppn;
    expect((await signIn(serviceEppn)).headers.get('location')).toBe(appURL);
    expect(database.user).toMatchObject([{ eppn: serviceEppn }]);

    const mapfile = join(dir, 'updated-oauth-mapfile');
    writeFileSync(mapfile, `"${allowedEppn}" allowed\n`);
    process.env.OAUTH_MAPFILE_PATH = mapfile;
    const response = await signIn(serviceEppn);
    expect(response.status).toBe(302);
    expect(
      new URL(response.headers.get('location')!).searchParams.get('error'),
    ).toBe('access_denied');
    expect(database.session).toHaveLength(2);
  });

  it('allows a CILogon profile without ePPN when the mapfile is disabled', async () => {
    delete process.env.OAUTH_MAPFILE_PATH;
    expect((await signIn()).headers.get('location')).toBe(appURL);
    expect(database.session).toHaveLength(1);
  });
});
