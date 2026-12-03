import { readFileSync, statSync } from 'node:fs';

/**
 * Delta oauth-mapfile lines look like:
 *   "user@ncsa.illinois.edu" netid
 * Only the quoted ePPN (first column) is used for authorization.
 */
const MAPFILE_LINE_RE = /^"([^"]+)"\s+\S+/;

type MapfileCache = {
  path: string;
  mtimeMs: number;
  eppns: Set<string>;
};

let cache: MapfileCache | null = null;

export function parseOauthMapfileEppns(contents: string): Set<string> {
  const eppns = new Set<string>();

  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const match = MAPFILE_LINE_RE.exec(trimmed);
    if (!match?.[1]) {
      continue;
    }

    eppns.add(match[1]);
  }

  return eppns;
}

function loadOauthMapfileEppns(path: string): Set<string> {
  const mtimeMs = statSync(path).mtimeMs;
  if (cache?.path === path && cache.mtimeMs === mtimeMs) {
    return cache.eppns;
  }

  const eppns = parseOauthMapfileEppns(readFileSync(path, 'utf8'));
  cache = { path, mtimeMs, eppns };
  return eppns;
}

/**
 * Return true when `eppn` is listed in the mapfile first column.
 * Fail closed if the file cannot be read.
 */
export function isEppnAuthorizedByOauthMapfile(
  eppn: string | null | undefined,
  mapfilePath: string,
): boolean {
  const lookupEppn = eppn?.trim();
  if (!lookupEppn) {
    return false;
  }

  try {
    return loadOauthMapfileEppns(mapfilePath).has(lookupEppn);
  } catch (error) {
    console.error(`[oauth-mapfile] Failed to read ${mapfilePath}`, error);
    return false;
  }
}

/** Test helper — clears the in-process mapfile cache. */
export function resetOauthMapfileCacheForTests() {
  cache = null;
}
