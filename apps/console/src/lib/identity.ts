import type { IdentityClient } from "@academorix/identity";
import { createFixtureIdentityClient, createMagicLinkOutbox } from "@academorix/identity/fixtures";
import { localStorageTokenStore } from "@academorix/identity/web";

import { api, liveBackend } from "./api";

/**
 * The console's identity client. Fixture mode (default): demo accounts, any password, magic
 * links land in `magicLinkOutbox`, the demo token in localStorage. `VITE_API_MODE=http`:
 * Better Auth over the HttpOnly session cookie (`createWebIdentityClient`) — `session().token`
 * is then always null, so "signed in" is `session() !== null`, never "has a token".
 */
export const magicLinkOutbox = createMagicLinkOutbox();

/** Where the fixture identity keeps the demo session token (localStorage). */
const fixtureTokenStore = localStorageTokenStore("academorix.console.token");

export const identity: IdentityClient =
  liveBackend?.identity ??
  createFixtureIdentityClient(
    { api },
    {
      surface: "console",
      tokenStore: fixtureTokenStore,
      outbox: magicLinkOutbox,
    },
  );

/** True when sign-in goes to a real backend (no demo outbox, real passwords). */
export const identityIsLive = liveBackend !== null;

/**
 * Fixture sign-up: adopt the session token `verifyAccount` returned for the new (academy-less)
 * account — where the fixture identity reads it after a reload, and on the adapter now. Over
 * http the verification link signs the browser in with Better Auth's cookie instead.
 */
export async function adoptFixtureSessionToken(token: string): Promise<void> {
  if (identityIsLive) return;
  await fixtureTokenStore.set(token);
  api.setToken(token);
}
