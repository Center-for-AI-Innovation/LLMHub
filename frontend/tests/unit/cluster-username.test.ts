import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { resetOauthMapfileCacheForTests } from '@/lib/auth/oauth-mapfile';
import {
  clusterUsernameFromEmail,
  resolveClusterUsername,
} from '@/lib/cluster-username';

describe('clusterUsernameFromEmail', () => {
  it('returns the email local-part for a valid cluster login', () => {
    expect(clusterUsernameFromEmail('alice_13@illinois.edu')).toBe('alice_13');
  });

  it('trims whitespace around the local-part', () => {
    expect(clusterUsernameFromEmail('  bob@ncsa.illinois.edu  ')).toBe('bob');
  });

  it('uses the suffix after + for impersonation plus-addresses', () => {
    expect(
      clusterUsernameFromEmail(
        'rohan13+svcllmhubrohan13@ncsa.illinois.edu',
      ),
    ).toBe('svcllmhubrohan13');
  });

  it('returns null when the suffix after + is not a valid cluster login', () => {
    expect(
      clusterUsernameFromEmail('rohan13+@ncsa.illinois.edu'),
    ).toBeNull();
  });

  it('returns null for missing or invalid emails', () => {
    expect(clusterUsernameFromEmail(null)).toBeNull();
    expect(clusterUsernameFromEmail(undefined)).toBeNull();
    expect(clusterUsernameFromEmail('')).toBeNull();
    expect(clusterUsernameFromEmail('../alice@illinois.edu')).toBeNull();
    expect(clusterUsernameFromEmail('1alice@illinois.edu')).toBeNull();
  });
});

describe('resolveClusterUsername', () => {
  afterEach(() => {
    resetOauthMapfileCacheForTests();
  });

  function writeTempMapfile(contents: string) {
    const dir = mkdtempSync(join(tmpdir(), 'cluster-username-'));
    const path = join(dir, 'oauth-mapfile');
    writeFileSync(path, contents, 'utf8');
    return path;
  }

  it('falls back to the email when no mapfile is configured', () => {
    expect(
      resolveClusterUsername(
        { email: 'rohan13+svcllmhubrohan13@ncsa.illinois.edu', eppn: null },
        null,
      ),
    ).toBe('svcllmhubrohan13');
  });

  it('uses the mapfile login for the stored ePPN, not the email', () => {
    const path = writeTempMapfile('"jdoe@access-ci.org" janed\n');

    expect(
      resolveClusterUsername(
        { email: 'jdoe@example.edu', eppn: 'jdoe@access-ci.org' },
        path,
      ),
    ).toBe('janed');
  });

  it('returns null with a mapfile when the ePPN is missing or unlisted', () => {
    const path = writeTempMapfile('"jdoe@access-ci.org" janed\n');

    expect(
      resolveClusterUsername({ email: 'janed@illinois.edu', eppn: null }, path),
    ).toBeNull();
    expect(
      resolveClusterUsername(
        { email: 'janed@illinois.edu', eppn: 'janed@ncsa.illinois.edu' },
        path,
      ),
    ).toBeNull();
  });

  it('rejects a mapfile login that is not a valid cluster username', () => {
    const path = writeTempMapfile('"jdoe@access-ci.org" ../root\n');

    expect(
      resolveClusterUsername({ eppn: 'jdoe@access-ci.org' }, path),
    ).toBeNull();
  });
});
