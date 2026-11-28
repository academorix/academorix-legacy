import { createHttpClient } from "@academorix/api/http";
import { createWebIdentityClient } from "@academorix/identity/web";

import { operatorSessionRefused, stepUp } from "./step-up";

/*
 * The ops console only calls its own origin: `/api/*` is proxied to the Encore API by the Worker
 * (production) or Vite (development), which keep the operator session in host-only cookies
 * (ADR-0015). No API origin, no token and no tenant live in the page.
 */
const base = `${window.location.origin}/api`;

export const api = createHttpClient({
  baseURL: base,
  auth: { kind: "cookie" },
  // A sensitive write refused for want of a fresh second factor opens "Confirm it's you"; once
  // confirmed the client sends the same request again with the same Idempotency-Key. A locked or
  // expired operator session is the shell's to show (lock screen / sign-in), not a dialog.
  stepUp: {
    confirm: (reason) => {
      if (reason === "locked") {
        operatorSessionRefused();
        return Promise.resolve(false);
      }
      return stepUp.request();
    },
    onExpired: operatorSessionRefused,
  },
  // `settings`: Platform settings (`PUT /settings/values` at platform scope); the service checks the
  // Operator Flag, the second factor and the roster's `platform_config` itself.
  // `identity`: the account's security summary and step-up (`/identity/me/*`); the sign-in itself
  // goes through the identity client below (Ops is passwordless: no reset here).
  // `assistant`: Ops > Tours (`/assistant/operator/guides*`); the service checks the roster itself.
  services: ["support", "verification", "identity", "website", "settings", "assistant"],
});

export const identity = createWebIdentityClient({ baseURL: `${base}/auth`, apiBaseURL: base });
