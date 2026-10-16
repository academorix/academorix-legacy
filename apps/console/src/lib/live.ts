import { createHttpClient, createRealtime } from "@academorix/api/http";
import type { TokenStore } from "@academorix/identity";
import { jwtBearerAuth } from "@academorix/identity/native";
import { createNativeIdentityClient } from "@academorix/identity/native/live";
import { createWebIdentityClient } from "@academorix/identity/web";

import { API_MODE } from "./config";
import { IS_DESKTOP_BUILD } from "./desktop/runtime";
import { keychainTokenStore } from "./desktop/token-store";
import { maintenanceBlock } from "./remote-config";
import { readSupportToken } from "./support-session";
import { activeScope } from "./tenancy";

/*
 * The console's backend: the Encore API for this build's environment (`lib/config.ts`).
 *
 *   VITE_APP_ENV=development (default)   VITE_API_URL, or the local Encore API
 *                                        (http://localhost:4000, `encore run`)
 *   VITE_APP_ENV=staging | production    VITE_API_URL (required)
 *   VITE_API_SERVICES=all                optional: which mapped services are switched on
 *                                        (default: all but the person registry — `pnpm api:coverage`)
 *
 * Auth is Better Auth's HttpOnly session cookie (`credentials: "include"`): the page never holds
 * a token. A method without an endpoint (or of a switched-off service) answers "not available".
 *
 * The one exception is an operator's Impersonation Session (spec 046): when this tab holds the
 * entered session's credential (`lib/support-session.ts`, sessionStorage), the client sends it
 * as the bearer — and not the operator's cookie — so every request runs as the member, under
 * the server's acting-for guard. Entering and leaving reload the page.
 */

export function createLive() {
  if (API_MODE.mode !== "http") return null;
  const { baseURL, services, localDevelopment } = API_MODE;
  if (IS_DESKTOP_BUILD) return createDesktopLive(baseURL, services, localDevelopment);
  return {
    baseURL,
    api: createHttpClient({
      baseURL,
      auth: readSupportToken()
        ? { kind: "bearer", token: () => Promise.resolve(readSupportToken()) }
        : { kind: "cookie" },
      scopePath: () => activeScope.path(),
      localDevelopment,
      // Maintenance (spec 042): only the config calls go out until the platform is back.
      blocked: maintenanceBlock,
      ...(services ? { services } : {}),
    }),
    identity: createWebIdentityClient({ baseURL: `${baseURL}/auth`, apiBaseURL: baseURL }),
    // Presence + Live Boards (spec 047): same origin, same cookie, WebSocket streams.
    realtime: createRealtime({ baseURL, auth: { kind: "cookie" } }),
  };
}

/** The desktop app's backend: bearer session token in the OS keychain, JWT per request batch. */
function createDesktopLive(
  baseURL: string,
  services: Extract<typeof API_MODE, { mode: "http" }>["services"],
  localDevelopment: boolean,
) {
  const session = keychainTokenStore();
  const auth = jwtBearerAuth({ authBaseURL: `${baseURL}/auth`, session });
  // A sign-in or sign-out through the identity client changes who the cached JWT names: drop it.
  // (A rotated token, written by `auth` itself, must not: it would cancel its own mint.)
  const identityStore: TokenStore = {
    get: () => session.get(),
    set: async (t) => {
      auth.invalidate();
      await session.set(t);
    },
    clear: async () => {
      auth.invalidate();
      await session.clear();
    },
  };
  return {
    baseURL,
    api: createHttpClient({
      baseURL,
      auth,
      scopePath: () => activeScope.path(),
      localDevelopment,
      blocked: maintenanceBlock,
      ...(services ? { services } : {}),
    }),
    identity: createNativeIdentityClient({
      baseURL: `${baseURL}/auth`,
      apiBaseURL: baseURL,
      storage: identityStore,
    }),
    realtime: createRealtime({ baseURL, auth }),
  };
}

export type LiveBackend = NonNullable<ReturnType<typeof createLive>>;
