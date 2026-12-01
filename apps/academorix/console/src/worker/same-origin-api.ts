// Same-origin API for the console on workers.dev (dev and pull-request previews,
// apps/academorix/docs/src/internal/runbooks/review-loop.md). Those consoles live on `<worker>.academorix.workers.dev` and their
// API on Encore's `<env>-academorix-xt52.encr.app`: two different sites, so the API's session
// cookie would be a third-party cookie and the browser drops it. The Worker therefore serves the
// API under its own origin:
//
//   /api/*   forwarded to API_ORIGIN (prefix removed). The API's cookies come back host-only on
//            this Worker's host; the browser's cookies go up unchanged.
//
// On only where the Worker's `API_PROXY` var is "same-origin" (wrangler.jsonc env.dev /
// env.preview); never on staging or production, whose API shares the console's registrable domain.
//
// CSRF: a write (or a WebSocket handshake, which carries the cookie) must come from this host's
// own pages. The browser's Origin goes up unchanged, and Better Auth trusts exactly this console
// in that environment (services/platform/service-kit/env-config.ts `trustedOrigins`), nothing else on workers.dev.

import { EDGE_PROOF_HEADER } from "./custom-host.ts";
import { withoutShadowedExpiries } from "./set-cookie.ts";

/** The prefix the SPA calls (VITE_API_SAME_ORIGIN=1, src/functions/live.function.ts). */
export const SAME_ORIGIN_API_PREFIX = "/api";

/** Whether this Worker serves the API under its own origin (wrangler.jsonc `API_PROXY`). */
export const sameOriginApiOn = (mode: string | undefined): boolean => mode === "same-origin";

/** An upstream `Set-Cookie` with any `Domain` attribute removed: host-only on this Worker. */
export function hostOnlyCookie(header: string): string {
  return header
    .split(";")
    .filter((part, i) => i === 0 || !/^\s*domain\s*=/i.test(part))
    .join(";");
}

/** The API's own address for a `Location` it answered, as this Worker's `/api` address. */
export function localLocation(location: string, apiOrigin: string, self: string): string {
  const api = apiOrigin.replace(/\/+$/, "");
  return location === api || location.startsWith(`${api}/`) || location.startsWith(`${api}?`)
    ? `${self}${SAME_ORIGIN_API_PREFIX}${location.slice(api.length)}`
    : location;
}

/** `/api/*` → the API, or null for any other path (the SPA). */
export async function sameOriginApi(
  req: Request,
  url: URL,
  apiOrigin: string | undefined,
  edgeProof?: string,
  f: typeof fetch = fetch,
): Promise<Response | null> {
  const route = url.pathname;
  if (route !== SAME_ORIGIN_API_PREFIX && !route.startsWith(`${SAME_ORIGIN_API_PREFIX}/`))
    return null;
  if (!apiOrigin) return new Response(null, { status: 503 });
  const api = apiOrigin.replace(/\/+$/, "");
  const origin = req.headers.get("origin");
  const guarded =
    !["GET", "HEAD", "OPTIONS"].includes(req.method) ||
    req.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (guarded && origin && origin !== url.origin) return new Response(null, { status: 403 });
  const headers = new Headers(req.headers);
  headers.delete("host");
  headers.delete("referer");
  // A visitor can send these themselves: drop them, then vouch only for what the edge saw. With
  // the Worker secret EDGE_WORKER_SHARED_SECRET (= the API's EdgeWorkerSharedSecret) the API's
  // per-address limits count each visitor; without it every visitor shares the Worker's address.
  headers.delete("x-forwarded-for");
  headers.delete("x-real-ip");
  headers.delete(EDGE_PROOF_HEADER);
  const ip = req.headers.get("cf-connecting-ip")?.trim();
  if (ip && edgeProof) {
    headers.set("x-forwarded-for", ip);
    headers.set(EDGE_PROOF_HEADER, edgeProof);
  }
  const target = `${api}${route.slice(SAME_ORIGIN_API_PREFIX.length) || "/"}${url.search}`;
  const res = await f(target, {
    method: req.method,
    headers,
    // Buffered: API bodies are small JSON (files go to signed storage URLs, never through here).
    body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer(),
    redirect: "manual",
  });
  if (res.status === 101) return res; // WebSocket upgrade (presence, live boards)
  const out = new Headers(res.headers);
  out.delete("set-cookie");
  // Dropping Domain can turn two upstream cookies into one: never a set and a delete for one name (ACA-2707).
  for (const c of withoutShadowedExpiries(res.headers.getSetCookie().map(hostOnlyCookie)))
    out.append("set-cookie", c);
  const location = res.headers.get("location");
  if (location) out.set("location", localLocation(location, api, url.origin));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}
