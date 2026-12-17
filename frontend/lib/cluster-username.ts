import { clusterUsernameForEppn } from '@/lib/auth/oauth-mapfile';

const CLUSTER_USERNAME_RE = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;

/**
 * Derive the cluster login from an authenticated email address.
 *
 * NCSA/CILogon identities use the email local-part as the cluster username.
 * Impersonation test addresses such as
 * `rohan13+svcllmhubrohan13@ncsa.illinois.edu` keep only the suffix after `+`.
 */
export function clusterUsernameFromEmail(
  email: string | null | undefined,
): string | null {
  if (!email) {
    return null;
  }

  const localPart = email.split('@')[0]?.trim() ?? '';
  const plusIndex = localPart.lastIndexOf('+');
  const clusterUsername =
    plusIndex === -1 ? localPart : localPart.slice(plusIndex + 1).trim();

  if (!CLUSTER_USERNAME_RE.test(clusterUsername)) {
    return null;
  }

  return clusterUsername;
}

/**
 * Resolve the cluster login for a signed-in user.
 *
 * With an oauth-mapfile configured (Delta/DeltaAI), the login is the mapfile's
 * second column for the user's stored ePPN, and null when the ePPN is missing
 * or unlisted: ACCESS ePPNs often differ from the NCSA login, so the email is
 * never a safe substitute there. Without a mapfile, fall back to the email.
 */
export function resolveClusterUsername(
  user: { email?: string | null; eppn?: string | null },
  mapfilePath: string | null,
): string | null {
  if (!mapfilePath) {
    return clusterUsernameFromEmail(user.email);
  }

  const clusterUsername = clusterUsernameForEppn(user.eppn, mapfilePath);
  return clusterUsername && CLUSTER_USERNAME_RE.test(clusterUsername)
    ? clusterUsername
    : null;
}
