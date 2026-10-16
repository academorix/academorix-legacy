import { createHttpClient, createRealtime, type RealtimeOptions } from "@academorix/api/http";
import { createWebIdentityClient } from "@academorix/identity/web";

import { API_MODE } from "./config";
import { desktopBearer, desktopIdentity, isDesktop } from "./desktop-auth";
import { desktopWebSocket } from "./desktop-socket";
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
 * a token (the desktop shell is the exception: a bearer token from the OS keychain,
 * `lib/desktop-auth.ts`). A method without an endpoint (or of a switched-off service) answers
 * "not available".
 *
 * The one exception is an operator's Impersonation Session (spec 046): when this tab holds the
 * entered session's credential (`lib/support-session.ts`, sessionStorage), the client sends it
 * as the bearer — and not the operator's cookie — so every request runs as the member, under
 * the server's acting-for guard. Entering and leaving reload the page.
 */

export function createLive() {
  if (API_MODE.mode !== "http") return null;
  const { baseURL, services, localDevelopment } = API_MODE;
  // Desktop shell (Tauri, backlog 3D.4): the keychain session as a bearer — a cookie for the API
  // is third-party from `tauri://localhost`. Everywhere else the HttpOnly cookie.
  const desktop = isDesktop() ? desktopBearer(baseURL) : null;
  return {
    baseURL,
    api: createHttpClient({
      baseURL,
      auth: readSupportToken()
        ? { kind: "bearer", token: () => Promise.resolve(readSupportToken()) }
        : (desktop ?? { kind: "cookie" }),
      scopePath: () => activeScope.path(),
      localDevelopment,
      // Maintenance (spec 042): only the config calls go out until the platform is back.
      blocked: maintenanceBlock,
      ...(services ? { services } : {}),
    }),
    identity: desktop
      ? desktopIdentity(baseURL)
      : createWebIdentityClient({ baseURL: `${baseURL}/auth`, apiBaseURL: baseURL }),
    // Presence + Live Boards (spec 047): same origin, WebSocket streams. The browser's cookie
    // goes with the handshake by itself; the desktop's bearer needs a header, which a webview
    // WebSocket can't send — Tauri's websocket plugin can (lib/desktop-socket.ts).
    realtime: desktop
      ? createRealtime({
          baseURL,
          auth: desktop,
          WebSocket: desktopWebSocket() as unknown as NonNullable<RealtimeOptions["WebSocket"]>,
        })
      : createRealtime({ baseURL, auth: { kind: "cookie" } }),
  };
}

export type LiveBackend = NonNullable<ReturnType<typeof createLive>>;
