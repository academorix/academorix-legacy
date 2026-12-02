import type { AcademorixClient } from "@academorix/api";
import { createRealtime, createUnavailableClient } from "@academorix/api/http";
import { createWebHttpClient, usesSameOriginApi, webApiBaseURL } from "@academorix/api/http/web";
import type { IdentityClient } from "@academorix/identity";
import { createWebIdentityClient } from "@academorix/identity/web";
import { activeScope } from "@academorix/tenancy";
import { customDomainFromHost, hostTenantHint } from "@academorix/tenancy/host";

import { API_MODE, CONFIG_ERROR, CONSOLE_APEX, SAME_ORIGIN_FLAG } from "./config.function";
import { maintenanceBlock } from "./maintenance.function";
import { confirmForApi } from "./session-lock.function";

/*
 * Venue's backend: the one API client of the shared web factory (`@academorix/api/http/web`), so a screen reads the
 * data through the client interface and never through `fetch`, and the transport is the factory's alone (a
 * cookie session here; a keychain bearer when the desktop app bundles Venue, ACA-2666). The client sends the host's
 * academy as `X-Tenant-Hint` and the active scope as `X-Scope-Path`; both are hints the server checks against the
 * caller's memberships and grants, never a tenant or scope the page decides.
 *
 * `installBackend()` runs once, from `main.tsx`, BEFORE the first render; `api` and `identity` are live bindings
 * that hold their real values from then on. A build without a usable API origin gets clients that refuse
 * everything while the page shows `CONFIG_ERROR`.
 */

/** Until `installBackend()` runs this refuses everything; a misconfigured build keeps it. */
export let api: AcademorixClient = createUnavailableClient("The API isn't ready yet.");

/** What a misconfigured build holds: nothing answers. */
const unavailableIdentity = new Proxy({} as IdentityClient, {
  get: (_t, prop) =>
    typeof prop === "string" && prop !== "then"
      ? () => Promise.reject(new Error(CONFIG_ERROR ?? "No backend is configured for this build."))
      : undefined,
});

export let identity: IdentityClient = unavailableIdentity;

/** Presence and the change feed (spec 047): same origin, WebSocket streams; the cookie goes with the handshake. */
export let realtime: ReturnType<typeof createRealtime> | null = null;

export function installBackend(): void {
  if (API_MODE.mode !== "http") {
    api = createUnavailableClient(CONFIG_ERROR ?? "No backend is configured for this build.");
    return;
  }
  const { services, localDevelopment } = API_MODE;
  // On an academy's custom domain the Worker proxies `/api` with that host's own session (ADR 0014 §4): the
  // academorix.com cookie can't reach this page. On workers.dev the Worker serves the API on this origin too.
  const sameOrigin = usesSameOriginApi({
    customDomain: customDomainFromHost(window.location.host, CONSOLE_APEX) !== null,
    desktop: false,
    flag: SAME_ORIGIN_FLAG,
  });
  const baseURL = webApiBaseURL({
    configured: API_MODE.baseURL,
    origin: window.location.origin,
    sameOrigin,
  });
  api = createWebHttpClient({
    baseURL,
    scopePath: () => activeScope.path(),
    // Per-tab academy (ADR 0014 §5): two hosts, two academies, one session.
    tenantHint: hostTenantHint,
    localDevelopment,
    // Dev tools (seed-account sign-in) are the console's: Venue signs in on the console's own page.
    devTools: false,
    blocked: maintenanceBlock,
    ...(services ? { services } : {}),
    stepUp: { confirm: confirmForApi },
  });
  identity = createWebIdentityClient({ baseURL: `${baseURL}/auth`, apiBaseURL: baseURL });
  realtime = createRealtime({ baseURL, auth: { kind: "cookie" } });
}
