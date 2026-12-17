import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetOauthMapfileCacheForTests } from '@/lib/auth/oauth-mapfile';

const { authMock, addUserToDeploymentMock, getUserEppnMock } = vi.hoisted(
  () => ({
    authMock: vi.fn(),
    addUserToDeploymentMock: vi.fn(),
    getUserEppnMock: vi.fn(),
  }),
);

vi.mock('@/app/(auth)/auth', () => ({ auth: authMock }));
vi.mock('@/lib/db/queries', () => ({
  addUserToDeployment: addUserToDeploymentMock,
  getUserEppn: getUserEppnMock,
}));

function writeTempMapfile(contents: string) {
  const dir = mkdtempSync(join(tmpdir(), 'deployments-route-'));
  const path = join(dir, 'oauth-mapfile');
  writeFileSync(path, contents, 'utf8');
  return path;
}

import { POST } from '@/app/api/deployments/route';

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/deployments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/deployments', () => {
  beforeEach(() => {
    authMock.mockReset();
    addUserToDeploymentMock.mockReset();
    getUserEppnMock.mockReset();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetOauthMapfileCacheForTests();
  });

  it('forwards the selected account and session-derived cluster username, ignoring one from the client', async () => {
    authMock.mockResolvedValue({
      user: { id: 'user-1', email: 'alice_13@illinois.edu' },
    });
    addUserToDeploymentMock.mockResolvedValue({ id: 'auth-1' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'deployment-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      makeRequest({
        modelId: 'Qwen/Qwen3-8B',
        time: '00:30:00',
        partition: 'gpuA40x4',
        resource_type: 'A40',
        account: 'bgns-delta-gpu',
        clusterUsername: 'attacker',
      }),
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}'),
    );
    expect(payload.account).toBe('bgns-delta-gpu');
    expect(payload.clusterUsername).toBe('alice_13');
    expect(payload.userId).toBe('user-1');
  });

  it('strips the prefix before + when deriving the cluster username', async () => {
    authMock.mockResolvedValue({
      user: {
        id: 'user-1',
        email: 'rohan13+svcllmhubrohan13@ncsa.illinois.edu',
      },
    });
    addUserToDeploymentMock.mockResolvedValue({ id: 'auth-1' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'deployment-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      makeRequest({
        modelId: 'Qwen/Qwen3-8B',
        time: '00:30:00',
        partition: 'gpuA40x4',
        resource_type: 'A40',
        account: 'bfmz-delta-gpu',
      }),
    );

    expect(response.status).toBe(200);
    const payload = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}'),
    );
    expect(payload.clusterUsername).toBe('svcllmhubrohan13');
  });

  it('drops a client-supplied cluster username when none can be derived', async () => {
    authMock.mockResolvedValue({
      // A local part starting with a digit is not a valid cluster login.
      user: { id: 'user-1', email: '1-not-a-login@illinois.edu' },
    });
    addUserToDeploymentMock.mockResolvedValue({ id: 'auth-1' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'deployment-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      makeRequest({
        modelId: 'Qwen/Qwen3-8B',
        time: '00:30:00',
        partition: 'gpuA40x4',
        resource_type: 'A40',
        clusterUsername: 'svcllmhubsomeoneelse',
      }),
    );

    expect(response.status).toBe(200);
    const payload = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}'),
    );
    expect(payload).not.toHaveProperty('clusterUsername');
  });

  it('uses the mapfile login for the stored ePPN when a mapfile is configured', async () => {
    vi.stubEnv(
      'OAUTH_MAPFILE_PATH',
      writeTempMapfile('"jdoe@access-ci.org" janed\n'),
    );
    authMock.mockResolvedValue({
      user: { id: 'user-1', email: 'jdoe@example.edu' },
    });
    getUserEppnMock.mockResolvedValue('jdoe@access-ci.org');
    addUserToDeploymentMock.mockResolvedValue({ id: 'auth-1' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'deployment-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      makeRequest({
        modelId: 'Qwen/Qwen3-8B',
        time: '00:30:00',
        partition: 'gpuA40x4',
        resource_type: 'A40',
      }),
    );

    expect(response.status).toBe(200);
    expect(getUserEppnMock).toHaveBeenCalledWith('user-1');
    const payload = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}'),
    );
    expect(payload.clusterUsername).toBe('janed');
  });

  it('refuses the launch when a mapfile is configured and the ePPN is not listed', async () => {
    vi.stubEnv(
      'OAUTH_MAPFILE_PATH',
      writeTempMapfile('"jdoe@access-ci.org" janed\n'),
    );
    authMock.mockResolvedValue({
      user: { id: 'user-1', email: 'alice_13@illinois.edu' },
    });
    getUserEppnMock.mockResolvedValue('alice_13@ncsa.illinois.edu');

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      makeRequest({
        modelId: 'Qwen/Qwen3-8B',
        time: '00:30:00',
        partition: 'gpuA40x4',
        resource_type: 'A40',
      }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Your identity is not mapped to a cluster account.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(addUserToDeploymentMock).not.toHaveBeenCalled();
  });
});
