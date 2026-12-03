import { readFileSync, statSync } from 'node:fs';

/**
 * Delta oauth-mapfile lines look like:
 *   "user@ncsa.illinois.edu" netid
 * The quoted ePPN (first column) authorizes sign-in; the second column is the
 * cluster login that ePPN maps to.
 */
const MAPFILE_LINE_RE = /^"([^"]+)"\s+(\S+)/;

type MapfileCache = {
  path: string;
  mtimeMs: number;
  entries: Map<string, string>;
};

let cache: MapfileCache | null = null;

/** Parse mapfile lines into an ePPN → cluster login map. */
export function parseOauthMapfile(contents: string): Map<string, string> {
  const entries = new Map<string, string>();

  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const match = MAPFILE_LINE_RE.exec(trimmed);
    if (!match?.[1] || !match[2]) {
      continue;
    }

    entries.set(match[1], match[2]);
  }

  return entries;
}

function loadOauthMapfile(path: string): Map<string, string> {
  const mtimeMs = statSync(path).mtimeMs;
  if (cache?.path === path && cache.mtimeMs === mtimeMs) {
    return cache.entries;
  }

  const entries = parseOauthMapfile(readFileSync(path, 'utf8'));
  cache = { path, mtimeMs, entries };
  return entries;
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
    return loadOauthMapfile(mapfilePath).has(lookupEppn);
  } catch (error) {
    console.error(`[oauth-mapfile] Failed to read ${mapfilePath}`, error);
    return false;
  }
}

/**
 * Return the cluster login (second column) the mapfile assigns to `eppn`, or
 * null when the ePPN is missing, unlisted, or the file cannot be read.
 */
export function clusterUsernameForEppn(
  eppn: string | null | undefined,
  mapfilePath: string,
): string | null {
  const lookupEppn = eppn?.trim();
  if (!lookupEppn) {
    return null;
  }

  try {
    return loadOauthMapfile(mapfilePath).get(lookupEppn) ?? null;
  } catch (error) {
    console.error(`[oauth-mapfile] Failed to read ${mapfilePath}`, error);
    return null;
  }
}

/** Test helper — clears the in-process mapfile cache. */
export function resetOauthMapfileCacheForTests() {
  cache = null;
}
