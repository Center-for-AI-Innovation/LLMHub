import 'server-only';

import { betterAuth, APIError } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createAuthMiddleware, getOAuthState, isAPIError } from 'better-auth/api';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { nextCookies, toNextJsHandler } from 'better-auth/next-js';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import {
  DEFAULT_CILOGON_DISCOVERY_URL,
  DEFAULT_CILOGON_SKIN,
  getBaseURL,
  isCilogonEnabled,
} from '@/lib/auth/config';
import {
  assertDeltaAuthorized,
  type CilogonIdentity,
} from '@/lib/auth/delta-authorization';
import { db } from '@/lib/db';
import { account, session, user, verification } from '@/lib/db/schema';
import { claimPendingDeploymentInvitesForUser } from '@/lib/db/queries';
import type { AuthSession, AuthUser } from '@/lib/auth/types';
import { auditLog } from '@/lib/security/audit-log';

function normalizeUserName(email: string) {
  return email.split('@')[0] || 'Local User';
}

export const authConfig = {
  isCilogonEnabled: isCilogonEnabled(),
};

// Associate each verified profile with its OAuth callback so overlapping logins
// and older user records cannot supply the ePPN for the current sign-in.
const cilogonIdentities = new WeakMap<object, CilogonIdentity>();

async function currentCilogonIdentity() {
  const state = await getOAuthState();
  return state ? cilogonIdentities.get(state) : undefined;
}

const authPlugins = authConfig.isCilogonEnabled
  ? [
      genericOAuth({
        config: [
          {
            providerId: 'cilogon',
            clientId: process.env.CILOGON_CLIENT_ID || '',
            clientSecret: process.env.CILOGON_CLIENT_SECRET || '',
            discoveryUrl:
              process.env.CILOGON_DISCOVERY_URL || DEFAULT_CILOGON_DISCOVERY_URL,
            redirectURI: `${getBaseURL()}/api/auth/oauth2/callback/cilogon`,
            scopes: ['openid', 'email', 'profile', 'org.cilogon.userinfo'],
            authorizationUrlParams: {
              skin: process.env.CILOGON_SKIN || DEFAULT_CILOGON_SKIN,
            },
            async mapProfileToUser(profile) {
              const email = String(profile.email ?? '');
              const eppn =
                typeof profile.eppn === 'string'
                  ? profile.eppn.trim() || null
                  : null;
              const state = await getOAuthState();
              if (state) {
                cilogonIdentities.set(state, {
                  eppn,
                  subject: String(profile.id),
                });
              }

              return {
                email,
                eppn,
                name: String(
                  (profile.name ?? profile.given_name ?? email) || 'CILogon User',
                ),
                image: profile.picture ? String(profile.picture) : null,
                emailVerified: Boolean(profile.email_verified ?? true),
              };
            },
          },
        ],
      }),
      nextCookies(),
    ]
  : [nextCookies()];

export const betterAuthInstance = betterAuth({
  appName: 'LLM Hub',
  baseURL: getBaseURL(),
  basePath: '/api/auth',
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: 'pg',
    camelCase: true,
    schema: {
      user,
      session,
      account,
      verification,
    },
  }),
  advanced: {
    database: {
      generateId: 'uuid',
    },
  },
  user: {
    additionalFields: {
      eppn: {
        type: 'string',
        required: false,
        input: false,
        returned: false,
      },
      apiKeyHash: {
        type: 'string',
        required: false,
        input: false,
      },
      apiKeyExpiresAt: {
        type: 'date',
        required: false,
        input: false,
      },
    },
  },
  // Disable email and password authentication if CILogon is enabled
  emailAndPassword: {
    enabled: !authConfig.isCilogonEnabled,
  },
  plugins: authPlugins,
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const oauth = ctx.path === '/oauth2/callback/:providerId';
      const signUp = ctx.path === '/sign-up/email';
      const email = ctx.path === '/sign-in/email' || signUp;
      if ((!oauth && !email) || ctx.context.newSession) return;

      const result = ctx.context.returned;
      if (!isAPIError(result)) return;

      // Better Auth reports OAuth failures as redirects with an error parameter.
      const location = ctx.context.responseHeaders?.get('location');
      const oauthError =
        oauth && location && URL.canParse(location, ctx.context.baseURL)
          ? new URL(location, ctx.context.baseURL).searchParams.has('error')
          : false;
      if (result.statusCode >= 400 || oauthError) {
        auditLog('warn', signUp ? 'auth.sign_up_failed' : 'auth.sign_in_failed', {
          provider: oauth ? 'cilogon' : 'email',
          status: result.statusCode,
        });
      }
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: async (newUser, ctx) => {
          const email = typeof newUser.email === 'string' ? newUser.email : '';
          assertDeltaAuthorized(await currentCilogonIdentity(), ctx, 'user');

          if (newUser.name) {
            return;
          }

          return {
            data: {
              ...newUser,
              name: normalizeUserName(email),
            },
          };
        },
        after: async (createdUser) => {
          auditLog('info', 'auth.user_created', { user_id: createdUser.id });
          // After a new user is created, convert any pending deployment
          // invites for their email into AuthorizedUsers rows
          try {
            const email =
              typeof createdUser?.email === 'string' ? createdUser.email : '';
            const userId =
              typeof createdUser?.id === 'string' ? createdUser.id : '';
            if (!email || !userId) {
              return;
            }
            const claimed = await claimPendingDeploymentInvitesForUser({
              userId,
              email,
            });
            if (claimed > 0) {
              console.info(
                `Claimed ${claimed} pending deployment invite${
                  claimed === 1 ? '' : 's'
                } for new user ${email}`,
              );
            }
          } catch (error) {
            console.error(
              'Failed to claim pending deployment invites for new user',
              error,
            );
          }
        },
      },
    },
    session: {
      create: {
        before: async (newSession, ctx) => {
          if (!ctx) return;

          const identity = await currentCilogonIdentity();
          assertDeltaAuthorized(identity, ctx, 'session', newSession.userId);
          if (identity) {
            const adapter = ctx.context.internalAdapter;
            const dbUser = await adapter.findUserById(newSession.userId);
            const storedEppn = dbUser && 'eppn' in dbUser ? dbUser.eppn : null;
            if (dbUser && (storedEppn ?? null) !== identity.eppn) {
              await adapter.updateUser(newSession.userId, {
                eppn: identity.eppn,
              });
            }
          }
        },
        after: async (newSession, ctx) => {
          auditLog('info', 'auth.session_created', {
            user_id: newSession.userId,
            session_id: newSession.id,
            provider:
              ctx?.path === '/oauth2/callback/:providerId' ? 'cilogon' : 'email',
          });
        },
      },
      delete: {
        after: async (deletedSession, ctx) => {
          auditLog('info', 'auth.session_ended', {
            user_id: deletedSession.userId,
            session_id: deletedSession.id,
            reason: ctx?.path === '/sign-out' ? 'sign_out' : 'session_removed',
          });
        },
      },
    },
  },
});

const handlers = toNextJsHandler(betterAuthInstance);

export const { GET, POST, PATCH, PUT, DELETE } = handlers;

function mapSession(
  sessionData: Awaited<ReturnType<typeof betterAuthInstance.api.getSession>>,
): AuthSession | null {
  if (!sessionData) {
    return null;
  }

  return {
    session: sessionData.session,
    user: sessionData.user as AuthUser,
  };
}

export async function auth(): Promise<AuthSession | null> {
  const requestHeaders = await headers();
  const sessionData = await betterAuthInstance.api.getSession({
    headers: requestHeaders,
  });

  return mapSession(sessionData);
}

export async function signOut({
  redirectTo,
}: {
  redirectTo?: string;
} = {}) {
  const requestHeaders = await headers();

  await betterAuthInstance.api.signOut({
    headers: requestHeaders,
  });

  if (redirectTo) {
    redirect(redirectTo);
  }
}

export function isBetterAuthApiError(error: unknown): error is APIError {
  return error instanceof APIError;
}
