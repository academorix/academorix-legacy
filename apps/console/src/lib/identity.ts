import type { IdentityClient } from "@academorix/identity";

import { api, fixtures, liveBackend } from "./api";
import { CONFIG_ERROR } from "./config";

/**
 * The console's identity client. Fixture mode (development default): demo accounts, any
 * password, magic links land in `magicLinkOutbox`, the demo token in localStorage.
 * `VITE_API_MODE=http`: Better Auth over the HttpOnly session cookie (`createWebIdentityClient`)
 * — `session().token` is then always null, so "signed in" is `session() !== null`, never "has a
 * token". Staging / production builds carry no demo identity at all (see `./fixtures`).
 *
 * `installIdentity()` runs from `main.tsx` right after `installBackend()`, before the first
 * render; the exports are live bindings that hold their real values from then on.
 */

/** What a strict build without a backend holds: nothing answers (`AppRoot` shows CONFIG_ERROR). */
const unavailableIdentity = new Proxy({} as IdentityClient, {
  get: (_t, prop) =>
    typeof prop === "string" && prop !== "then"
      ? () => Promise.reject(new Error(CONFIG_ERROR ?? "No backend is configured for this build."))
      : undefined,
});

export let magicLinkOutbox: { take(email: string): string | null } = { take: () => null };

export let identity: IdentityClient = unavailableIdentity;

/** True when sign-in goes to a real backend (no demo outbox, real passwords). */
export let identityIsLive = false;

export function installIdentity(): void {
  magicLinkOutbox = fixtures ? fixtures.magicLinkOutbox : { take: () => null };
  identity = liveBackend?.identity ?? fixtures?.fixtureIdentity(api) ?? unavailableIdentity;
  identityIsLive = liveBackend !== null;
}

/**
 * Fixture sign-up: adopt the session token `verifyAccount` returned for the new (academy-less)
 * account — where the fixture identity reads it after a reload, and on the adapter now. Over
 * http the verification link signs the browser in with Better Auth's cookie instead.
 */
export async function adoptFixtureSessionToken(token: string): Promise<void> {
  if (!fixtures) return;
  await fixtures.fixtureTokenStore.set(token);
  api.setToken(token);
}
