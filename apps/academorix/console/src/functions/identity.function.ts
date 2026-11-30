import type { IdentityClient } from "@academorix/identity";

import { backend } from "./api.function";
import { CONFIG_ERROR } from "./config.function";

/**
 * The console's identity client: Better Auth over the HttpOnly session cookie
 * (`createWebIdentityClient`) — `session().token` is always null, so "signed in" is
 * `session() !== null`, never "has a token".
 *
 * `installIdentity()` runs from `main.tsx` right after `installBackend()`, before the first
 * render; the export is a live binding that holds its real value from then on.
 */

/** What a misconfigured build holds: nothing answers (`AppRoot` shows CONFIG_ERROR). */
const unavailableIdentity = new Proxy({} as IdentityClient, {
  get: (_t, prop) =>
    typeof prop === "string" && prop !== "then"
      ? () => Promise.reject(new Error(CONFIG_ERROR ?? "No backend is configured for this build."))
      : undefined,
});

export let identity: IdentityClient = unavailableIdentity;

export function installIdentity(): void {
  identity = backend?.identity ?? unavailableIdentity;
}
