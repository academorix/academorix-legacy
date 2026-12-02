import { createRealtime, type HttpAuth } from "@academorix/api/http";
import { createWebHttpClient, usesSameOriginApi, webApiBaseURL } from "@academorix/api/http/web";
import { createBetterAuthIdentityClient } from "@academorix/identity/better-auth";
import { createWebIdentityClient } from "@academorix/identity/web";

import { API_PREFIX } from "../worker/custom-host";
import {
  desktopToken,
  desktopTokenStore,
  isDesktop,
  storeDesktopToken,
} from "./desktop-auth.function";
import { desktopWebSocket, shellConnect } from "./desktop-socket.function";
import { API_MODE } from "./config.function";
import { confirmForApi } from "./session-lock.function";
import { hostTenantHint, maintenanceBlock } from "./remote-config.function";
import { readSupportToken } from "./support-session.function";
import { activeScope } from "../components/tenancy/tenancy";
import { currentCustomDomainHint } from "./workspace-host.function";

/*
 * The console's backend: the Encore API for this build's environment (`lib/config.ts`).
 *
 *   VITE_APP_ENV=development (default)   VITE_API_URL, or the local Encore API
 *                                        (http://localhost:4000, `encore run`)
 *   VITE_APP_ENV=staging | production    VITE_API_URL (required)
 *   VITE_API_SERVICES=all                optional: which mapped services are switched on
 *                                        (default: all but the person registry — `pnpm academorix api coverage`)
 *
 * Auth is Better Auth's HttpOnly session cookie (`credentials: "include"`): the page never holds
 * a token. A method without an endpoint (or of a switched-off service) answers "not available".
 *
 * The one exception is an operator's Impersonation Session (spec 046): when this tab holds the
 * entered session's credential (`lib/support-session.ts`, sessionStorage), the client sends it
 * as the bearer — and not the operator's cookie — so every request runs as the member, under
 * the server's acting-for guard. Entering and leaving reload the page.
 *
 * The desktop app (backlog 3D.4) has no cookie at all: its window is not a web origin the API's
 * cookie can belong to. Its session token sits in the OS keychain (lib/desktop-auth.ts) and this
 * page sends it as `Authorization: Bearer` on API calls and on Better Auth's own routes. The live
 * streams are opened by the shell (lib/desktop-socket.ts), to the API only, and the shell adds
 * the token to the handshake itself. Never in a URL.
 */

export function createLive() {
  if (API_MODE.mode !== "http") return null;
  const { services, localDevelopment } = API_MODE;
  // The web build (`__DESKTOP__` false) folds every desktop branch below away.
  const desktop = __DESKTOP__ && isDesktop();
  const socket = desktop ? shellConnect() : null;
  // On an academy's custom domain the Worker proxies `/api` with that host's own session
  // (src/worker/custom-host.ts, ADR 0014 §4): the academorix.com cookie can't reach this page.
  // On workers.dev (dev and pull-request previews, VITE_API_SAME_ORIGIN=1) the Worker serves the
  // API on this origin too (src/worker/same-origin-api.ts), so the session cookie is first-party.
  // The rule and the base are the shared web factory's (`@academorix/api/http/web`).
  const sameOriginFlag: unknown = import.meta.env.VITE_API_SAME_ORIGIN;
  const sameOrigin = usesSameOriginApi({
    customDomain: !!currentCustomDomainHint(),
    desktop,
    flag: typeof sameOriginFlag === "string" ? sameOriginFlag : undefined,
  });
  const baseURL = webApiBaseURL({
    configured: API_MODE.baseURL,
    origin: window.location.origin,
    sameOrigin,
  });
  const devTools = __DEV_TOOLS__ && !desktop && !readSupportToken();
  // Staging (CTO ruling 27 Nov): the console is behind Cloudflare Access and the API is not, so
  // Dev tools' two calls go to this origin, whose Worker forwards only `/api/dev/*` and
  // `/api/auth/dev/*` with the Access token (src/worker/dev-tools-proxy.ts). Everything else still
  // calls the API directly. Dev and previews already serve the whole API on this origin.
  const devToolsBaseURL =
    devTools && !sameOrigin && (import.meta.env.VITE_APP_ENV as string | undefined) === "staging"
      ? `${window.location.origin}${API_PREFIX}`
      : undefined;
  const desktopAuth: HttpAuth | null = desktop
    ? { kind: "bearer", token: desktopToken, onToken: storeDesktopToken }
    : null;
  const api = createWebHttpClient({
    baseURL,
    // A support session's bearer wins inside the factory; the cookie is its default.
    supportToken: readSupportToken,
    // Desktop shell: the keychain token, not a cookie (lib/desktop-auth.ts, 3D.4).
    ...(desktopAuth ? { auth: desktopAuth } : {}),
    scopePath: () => activeScope.path(),
    // Per-tab academy (ADR 0014 §5): two hosts, two academies, one session.
    tenantHint: hostTenantHint,
    localDevelopment,
    // Dev tools (R1-07): a development, staging or preview browser build may list the seed
    // accounts and sign one in; the API answers only on a test environment behind Cloudflare
    // Access. Off in production (compiled out), in the desktop app and in a support session.
    devTools,
    ...(devToolsBaseURL ? { devToolsBaseURL } : {}),
    // Maintenance (spec 042): only the config calls go out until the platform is back.
    blocked: maintenanceBlock,
    ...(services ? { services } : {}),
    // The session lock (ui.md "Lock screen"): a request refused with `session_locked` shows the
    // lock screen in every tab, waits, and is sent again once unlocked. ACA-2769: one refused with
    // `step_up_required` opens "Confirm it's you" and is sent again once a factor was proved.
    stepUp: { confirm: confirmForApi },
  });
  return {
    baseURL,
    api,
    identity: desktop
      ? createBetterAuthIdentityClient({
          baseURL: `${baseURL}/auth`,
          apiBaseURL: baseURL,
          bearer: desktopTokenStore,
        })
      : createWebIdentityClient({ baseURL: `${baseURL}/auth`, apiBaseURL: baseURL }),
    // Presence + Live Boards (spec 047): same origin, WebSocket streams. A browser's cookie
    // goes with the handshake by itself; in the app the shell opens them and adds the bearer.
    realtime: createRealtime(
      desktop
        ? {
            baseURL,
            auth: { kind: "bearer", token: desktopToken },
            ...(socket ? { WebSocket: desktopWebSocket(socket) as never } : {}),
          }
        : { baseURL, auth: { kind: "cookie" } },
    ),
  };
}

export type LiveBackend = NonNullable<ReturnType<typeof createLive>>;
