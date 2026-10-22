import { getOAuthState } from "better-auth/api";
import { appMeta } from "encore.dev";

import { envConfig } from "../../lib/env-config";
import { consolePage } from "./mailer";
import { uaePassCredentials, uaePassIdnHashKey, uaePassIdnKeyring } from "./secrets";
import {
  takePendingIdentity,
  UAE_PASS_PROVIDER_ID,
  uaePassGate,
  uaePassOAuth,
  type UaePassGateAction,
} from "./uae-pass";
import { deleteUaePassIdentity, persistAfterAccountWrite, userWithIdnHash } from "./uae-pass-store";
import { recordUaePassProfile } from "./uae-pass-verification";

/*
 * The Better Auth wiring for UAE PASS (backlog 16.3, ADR 0030): the provider config for this
 * environment, the `user.validateUserInfo` gate and the account database hooks. better-auth.ts
 * mounts them; everything here is a no-op for every other provider.
 */

/** This environment's UAE PASS provider config, or undefined while its secrets are unset. */
export function uaePassProvider(basePath: string) {
  return uaePassOAuth(uaePassCredentials(), {
    production: appMeta().environment.type === "production",
    authBaseURL: `${envConfig().apiBaseUrl}${basePath}`,
    postLogoutURL: consolePage("/sign-in"),
    crypto: { keyring: uaePassIdnKeyring, hashKey: uaePassIdnHashKey },
    onProfile: recordUaePassProfile,
  });
}

interface ValidateInput {
  user: { id?: string | null } & Record<string, unknown>;
  source: {
    action: UaePassGateAction;
    method: string;
    oauth?: { providerId: string; profile?: Record<string, unknown> } | undefined;
  };
}

/** `user.validateUserInfo`: the UAE PASS sign-in / link / sign-up policy. */
export async function validateUaePassUserInfo(
  data: ValidateInput,
): Promise<{ error: string; errorDescription: string } | undefined> {
  if (data.source.method !== "oauth" || data.source.oauth?.providerId !== UAE_PASS_PROVIDER_ID)
    return undefined;
  const userId = typeof data.user.id === "string" ? data.user.id : null;
  // An explicit link is a callback whose OAuth state was minted by `linkSocial` for the
  // signed-in user (Better Auth sets `link` server-side; a client can't put it there).
  const state = data.source.action === "link-account" ? await getOAuthState() : null;
  const explicitLink = Boolean(state?.link && userId && state.link.userId === userId);
  const refusal = await uaePassGate(
    { action: data.source.action, userId, profile: data.source.oauth.profile, explicitLink },
    { userWithIdnHash },
  );
  return refusal ? { error: refusal.error, errorDescription: refusal.errorDescription } : undefined;
}

type AccountLike = { providerId?: unknown } & Record<string, unknown>;

const isUaePass = (a: AccountLike | null | undefined) => a?.providerId === UAE_PASS_PROVIDER_ID;

/**
 * No UAE PASS token is kept: the access token was used once for userinfo and nothing calls
 * UAE PASS later, so the account row holds the link only.
 */
const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null } as const;

export const uaePassAccountHooks = {
  create: {
    before: async <T extends AccountLike>(account: T) =>
      isUaePass(account) ? { data: { ...account, ...NO_TOKENS } } : undefined,
    after: async (account: AccountLike) => {
      if (!isUaePass(account)) return;
      const a = account as unknown as { userId: string; accountId: string };
      await persistAfterAccountWrite(a, takePendingIdentity(a.accountId));
    },
  },
  update: {
    before: async <T extends AccountLike>(data: Partial<T> & AccountLike) =>
      isUaePass(data) ? { data: { ...data, ...NO_TOKENS } } : undefined,
    after: async (account: AccountLike | null) => {
      if (!account || !isUaePass(account)) return;
      const a = account as unknown as { userId: string; accountId: string };
      await persistAfterAccountWrite(a, takePendingIdentity(a.accountId));
    },
  },
  delete: {
    // Unlink (Settings → Security): the verified attributes go with the link.
    after: async (account: AccountLike) => {
      if (!isUaePass(account)) return;
      await deleteUaePassIdentity(String(account.userId));
    },
  },
};
