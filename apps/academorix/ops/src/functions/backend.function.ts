import { createHttpClient, type StepUpOptions } from "@academorix/api/http";
import { createWebIdentityClient } from "@academorix/identity/web";
import { createSessionLock, openLockChannel } from "@academorix/web-ui/lock";

import { operatorSessionRefused, stepUp } from "./step-up.function";

/*
 * The ops console only calls its own origin: `/api/*` is proxied to the Encore API by the Worker
 * (production) or Vite (development), which keep the operator session in host-only cookies
 * (ADR-0015). No API origin, no token and no tenant live in the page.
 */
const base = `${window.location.origin}/api`;

/**
 * A sensitive write refused for want of a fresh second factor opens "Confirm it's you"; once
 * confirmed the client sends the same request again with the same Idempotency-Key. A locked
 * session (`operator_session_locked`, `session_locked`) shows the lock screen in every tab; the
 * refused request waits and is sent again once unlocked. An expired one goes to the sign-in. Shared
 * with the Worker's own maintenance switch (`lib/maintenance-api.ts`, ACA-2928).
 */
export const stepUpOptions: StepUpOptions = {
  confirm: (reason) => {
    if (reason === "locked") {
      sessionLock.markLocked();
      operatorSessionRefused();
      return sessionLock.waitForUnlock();
    }
    return stepUp.request();
  },
  onExpired: operatorSessionRefused,
};

export const api = createHttpClient({
  baseURL: base,
  auth: { kind: "cookie" },
  stepUp: stepUpOptions,
  // `settings`: Platform settings (`PUT /settings/values` at platform scope); the service checks the
  // Operator Flag, the second factor and the roster's `platform_config` itself.
  // `identity`: the account's security summary and step-up (`/identity/me/*`); the sign-in itself
  // goes through the identity client below (Ops is passwordless: no reset here).
  // `assistant`: Ops > Tours (`/assistant/operator/guides*`); the service checks the roster itself.
  services: ["support", "verification", "identity", "website", "settings", "assistant"],
});

export const identity = createWebIdentityClient({ baseURL: `${base}/auth`, apiBaseURL: base });

/**
 * The session lock (ui.md "Lock screen (console and Ops)"): one store for every Ops tab of this
 * browser. Locking here tells the server (`POST /identity/me/operator-session/lock`, which locks the
 * operator authority and the session: the operator gate binds that call) and every other tab, which
 * show the lock screen at once.
 */
export const sessionLock = createSessionLock({ channel: openLockChannel() });
