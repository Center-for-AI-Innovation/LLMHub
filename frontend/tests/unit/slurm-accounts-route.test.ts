import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetOauthMapfileCacheForTests } from '@/lib/auth/oauth-mapfile';

const { authMock, getUserEppnMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  getUserEppnMock: vi.fn(),
}));

vi.mock('@/app/(auth)/auth', () => ({ auth: authMock }));
vi.mock('@/lib/db/queries', () => ({ getUserEppn: getUserEppnMock }));

function writeTempMapfile(contents: string) {
  const dir = mkdtempSync(join(tmpdir(), 'slurm-accounts-route-'));
  const path = join(dir, 'oauth-mapfile');
  writeFileSync(path, contents, 'utf8');
  return path;
}

import { GET } from '@/app/api/slurm-accounts/route';

describe('GET /api/slurm-accounts', () => {
  beforeEach(() => {
    authMock.mockReset();
    getUserEppnMock.mockReset();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetOauthMapfileCacheForTests();
  });

  it('returns 403 when a mapfile is configured and the ePPN is not listed', async () => {
    vi.stubEnv(
      'OAUTH_MAPFILE_PATH',
      writeTempMapfile('"jdoe@access-ci.org" janed\n'),
    );
    authMock.mockResolvedValue({
      user: { id: 'user-1', email: 'alice_13@illinois.edu' },
    });
    getUserEppnMock.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Your identity is not mapped to a cluster account.',
    });
  });

  it('forwards the mapfile login for the stored ePPN', async () => {
    vi.stubEnv(
      'OAUTH_MAPFILE_PATH',
      writeTempMapfile('"jdoe@access-ci.org" janed\n'),
    );
    authMock.mockResolvedValue({
      user: { id: 'user-1', email: 'jdoe@example.edu' },
    });
    getUserEppnMock.mockResolvedValue('jdoe@access-ci.org');

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ accounts: [], defaultAccount: null }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await GET();

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      'clusterUsername=janed',
    );
  });

  it('returns 401 when there is no session', async () => {
    authMock.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 400 when the email cannot be mapped to a cluster username', async () => {
    authMock.mockResolvedValue({
      user: { id: 'user-1', email: '../alice@illinois.edu' },
    });

    const response = await GET();

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error:
        'Could not determine your cluster username from the signed-in email.',
    });
  });

  it('forwards the session-derived cluster username to the backend', async () => {
    authMock.mockResolvedValue({
      user: { id: 'user-1', email: 'alice_13@illinois.edu' },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        accounts: ['proj-delta-cpu', 'proj-delta-gpu'],
        defaultAccount: 'proj-delta-gpu',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestedUrl).toContain('/api/models/slurm-accounts');
    expect(requestedUrl).toContain('clusterUsername=alice_13');
    expect(await response.json()).toEqual({
      accounts: ['proj-delta-cpu', 'proj-delta-gpu'],
      defaultAccount: 'proj-delta-gpu',
    });
  });

  it('strips the prefix before + when deriving the cluster username', async () => {
    authMock.mockResolvedValue({
      user: {
        id: 'user-1',
        email: 'rohan13+svcllmhubrohan13@ncsa.illinois.edu',
      },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        accounts: ['bfmz-delta-gpu'],
        defaultAccount: 'bfmz-delta-gpu',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET();

    const requestedUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestedUrl).toContain('clusterUsername=svcllmhubrohan13');
    expect(response.status).toBe(200);
  });
});
