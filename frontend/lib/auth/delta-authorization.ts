import { APIError } from 'better-auth';

import { getOauthMapfilePath } from '@/lib/auth/config';
import { isEppnAuthorizedByOauthMapfile } from '@/lib/auth/oauth-mapfile';
import { auditLog } from '@/lib/security/audit-log';

export const DELTA_UNAUTHORIZED_MESSAGE =
  'Your identity is not authorized to use LLM Hub on this cluster.';
export const DELTA_UNAUTHORIZED_CODE = 'DELTA_UNAUTHORIZED';
export const DELTA_UNAUTHORIZED_OAUTH_ERROR = 'access_denied';

export type CilogonIdentity = {
  eppn: string | null;
  subject: string;
};

type AuthHookContext = {
  path?: string;
  redirect: (url: string) => unknown;
  context: {
    baseURL: string;
    options: {
      onAPIError?: {
        errorURL?: string;
      };
    };
  };
} | null;

/**
 * Which Better Auth database hook is calling the guard. The two hooks are
 * handled differently by Better Auth during the OAuth callback:
 *
 * - `user` (user.create.before) runs inside `handleOAuthUserInfo`'s try/catch.
 *   A thrown redirect (an `APIError` with no message) is swallowed there and
 *   turned into `{ error: "", data: null }`, which the generic-oauth callback
 *   mistakes for success and then crashes destructuring `null`. Throwing a
 *   message-bearing `APIError` instead makes Better Auth redirect to its error
 *   page with that message as the `error` code.
 * - `session` (session.create.before) runs outside that try/catch, so a thrown
 *   redirect propagates and we can include a human-readable description.
 */
type DeltaAuthorizationHook = 'user' | 'session';

function isOAuthCallbackPath(path: string | undefined) {
  return Boolean(
    path?.startsWith('/callback') || path?.startsWith('/oauth2/callback'),
  );
}

/**
 * When OAUTH_MAPFILE_PATH is set, require the authenticated CILogon ePPN to
 * match the first column of the mapfile.
 */
export function assertDeltaAuthorized(
  identity: CilogonIdentity | undefined,
  ctx: AuthHookContext,
  hook: DeltaAuthorizationHook,
  userId?: string,
) {
  const mapfilePath = getOauthMapfilePath();
  if (!mapfilePath) {
    return;
  }

  const eppn = identity?.eppn;
  if (isEppnAuthorizedByOauthMapfile(eppn, mapfilePath)) {
    if (hook === 'session' && identity) {
      auditLog('info', 'auth.mapfile_allowed', {
        user_id: userId,
        subject: identity.subject,
        eppn: identity.eppn,
      });
    }
    return;
  }

  auditLog('warn', 'auth.mapfile_denied', {
    authenticated: Boolean(identity),
    user_id: userId,
    subject: identity?.subject,
    eppn: eppn ?? null,
    reason: eppn ? 'mapfile_check_failed' : 'missing_eppn',
  });

  if (ctx && isOAuthCallbackPath(ctx.path)) {
    if (hook === 'user') {
      throw new APIError('FORBIDDEN', {
        message: 'unauthorized',
        code: DELTA_UNAUTHORIZED_CODE,
      });
    }

    const redirectURI =
      ctx.context.options.onAPIError?.errorURL ||
      `${ctx.context.baseURL}/error`;
    throw ctx.redirect(
      `${redirectURI}?error=${DELTA_UNAUTHORIZED_OAUTH_ERROR}&error_description=${encodeURIComponent(
        DELTA_UNAUTHORIZED_MESSAGE,
      )}`,
    );
  }

  throw new APIError('FORBIDDEN', {
    message: DELTA_UNAUTHORIZED_MESSAGE,
    code: DELTA_UNAUTHORIZED_CODE,
  });
}
