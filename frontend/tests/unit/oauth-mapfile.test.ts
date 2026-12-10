import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  clusterUsernameForEppn,
  isEppnAuthorizedByOauthMapfile,
  parseOauthMapfile,
  resetOauthMapfileCacheForTests,
} from '@/lib/auth/oauth-mapfile';

afterEach(() => {
  resetOauthMapfileCacheForTests();
});

function writeTempMapfile(contents: string) {
  const dir = mkdtempSync(join(tmpdir(), 'oauth-mapfile-'));
  const path = join(dir, 'oauth-mapfile');
  writeFileSync(path, contents, 'utf8');
  return path;
}

describe('parseOauthMapfile', () => {
  it('maps the quoted first-column ePPNs to the second-column login', () => {
    const ePPNs = parseOauthMapfile(`
"mingtaohu@ncsa.illinois.edu" mingtaohu
"svcllmhubrohan13@ncsa.illinois.edu" svcllmhubrohan13
# comment
not-a-valid-line
`);

    expect(ePPNs.get('mingtaohu@ncsa.illinois.edu')).toBe('mingtaohu');
    expect(ePPNs.get('svcllmhubrohan13@ncsa.illinois.edu')).toBe(
      'svcllmhubrohan13',
    );
    expect(ePPNs.size).toBe(2);
  });
});

describe('isEppnAuthorizedByOauthMapfile', () => {
  it('authorizes an exact first-column ePPN match', () => {
    const path = writeTempMapfile(
      '"rohan13@ncsa.illinois.edu" rohan13\n"other@ncsa.illinois.edu" other\n',
    );

    expect(
      isEppnAuthorizedByOauthMapfile('rohan13@ncsa.illinois.edu', path),
    ).toBe(true);
    expect(
      isEppnAuthorizedByOauthMapfile('missing@ncsa.illinois.edu', path),
    ).toBe(false);
  });

  it('matches plus signs literally', () => {
    const path = writeTempMapfile(
      '"svcllmhubrohan13@ncsa.illinois.edu" svcllmhubrohan13\n',
    );

    expect(
      isEppnAuthorizedByOauthMapfile(
        'rohan13+svcllmhubrohan13@ncsa.illinois.edu',
        path,
      ),
    ).toBe(false);
    expect(
      isEppnAuthorizedByOauthMapfile(
        'svcllmhubrohan13@ncsa.illinois.edu',
        path,
      ),
    ).toBe(true);
  });

  it('does not match on the second-column cluster username alone', () => {
    const path = writeTempMapfile('"rmarwaha@access-ci.org" rohan13\n');

    expect(isEppnAuthorizedByOauthMapfile('rohan13@access-ci.org', path)).toBe(
      false,
    );
    expect(isEppnAuthorizedByOauthMapfile('rmarwaha@access-ci.org', path)).toBe(
      true,
    );
  });

  it.each([
    undefined,
    null,
    '',
    '  ',
  ])('rejects a missing ePPN (%j)', (eppn) => {
    const path = writeTempMapfile('"allowed@illinois.edu" allowed\n');
    expect(isEppnAuthorizedByOauthMapfile(eppn, path)).toBe(false);
  });

  it('fails closed when the mapfile cannot be read', () => {
    expect(
      isEppnAuthorizedByOauthMapfile(
        'rohan13@ncsa.illinois.edu',
        '/tmp/does-not-exist-oauth-mapfile',
      ),
    ).toBe(false);
  });
});

describe('clusterUsernameForEppn', () => {
  it('returns the second-column login for a listed ePPN', () => {
    const path = writeTempMapfile(
      '"rohan13@ncsa.illinois.edu" rohan13\n"rmarwaha@access-ci.org" rohan13\n',
    );

    expect(clusterUsernameForEppn('rohan13@ncsa.illinois.edu', path)).toBe(
      'rohan13',
    );
    // ACCESS ePPNs need not share the login's local part.
    expect(clusterUsernameForEppn('rmarwaha@access-ci.org', path)).toBe(
      'rohan13',
    );
  });

  it('returns null for an unlisted or missing ePPN', () => {
    const path = writeTempMapfile('"rohan13@ncsa.illinois.edu" rohan13\n');

    expect(clusterUsernameForEppn('other@ncsa.illinois.edu', path)).toBeNull();
    expect(clusterUsernameForEppn(null, path)).toBeNull();
    expect(clusterUsernameForEppn('  ', path)).toBeNull();
  });

  it('returns null when the mapfile cannot be read', () => {
    expect(
      clusterUsernameForEppn(
        'rohan13@ncsa.illinois.edu',
        '/tmp/does-not-exist-oauth-mapfile',
      ),
    ).toBeNull();
  });
});
