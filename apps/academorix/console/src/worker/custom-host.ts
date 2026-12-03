// Sign-in and API access on an academy's custom domain (ADR 0014 §4, row 20.27).
//
// A custom host (`portal.example.com`) can't share the academorix.com session cookie, and the
// browser won't send a cookie of its own to `api.academorix.com`. So the console Worker on that
// host does three things (the backend half is services/id/identity/src/modules/identity/actions/custom-host-sign-in.action.ts):
//
//   GET /auth/start?next=/x   PKCE verifier + state into a short-lived host-only cookie, then
//                             302 to auth.academorix.com/custom-host?return&state&code_challenge
//   GET /auth/callback        state checked against that cookie; the one-time code + verifier are
//                             exchanged at the API for a session token, set as `__Host-amx_session`
//   /api/*                    same-origin proxy to the API: the session cookie becomes
//                             `Authorization: Bearer`, and no cookie travels either way
//
// The token never reaches page script (HttpOnly). The SPA on a custom host calls `/api`
// (src/functions/live.function.ts). Removing the domain deletes every session on it server side.

import { APEX, authHost } from "./hosts.ts";

/**
 * Hosts that are ours (or local), never an academy's custom domain. A COPY of `PLATFORM_SUFFIXES` in
 * `@academorix/domain` (platform-hosts.ts, ACA-3137 FLAG 9), the one source of truth: this Worker's bundle
 * imports no workspace package. src/functions/__tests__/custom-host-list.test.ts fails when they differ.
 */
export const PLATFORM_SUFFIXES: readonly string[] = [
  "academorix.com",
  "academorix.app",
  "academorix.dev",
  // staging-aws's platform domain (console., auth., <slug>.) and its academy websites.
  "academorix.online",
  // production academy websites (<slug>.academorix.site).
  "academorix.site",
  "workers.dev",
  "localhost",
];

export const SESSION_COOKIE = "__Host-amx_session";
/** The console page a custom host lands on after the hand-off (routes/auth-status.tsx `AuthReturnPage`). */
export const RETURN_PATH = "/auth/return";
export const PKCE_COOKIE = "__Host-amx_pkce";
/** The same-origin prefix the SPA calls on a custom host. */
export const API_PREFIX = "/api";

const PKCE_TTL_S = 600;

/** Whether `host` (no port) is an academy's custom domain rather than one of ours. */
export function isCustomHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.startsWith("[")) return false;
  return !PLATFORM_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`));
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const randomUrl = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

/** RFC 7636 S256: base64url(sha256(verifier)). */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

/** A same-origin path to land on after sign-in; anything else is `/`. */
export function safePath(next: string | null): string {
  return next && /^\/(?![/\\])[^\s]*$/.test(next) && !next.startsWith("/auth/") ? next : "/";
}

export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

const cookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

const redirect = (location: string, cookies: string[] = []) => {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
};

/** The header our Workers prove themselves with; the API compares it with `EdgeWorkerSharedSecret`. */
export const EDGE_PROOF_HEADER = "x-academorix-edge-proof";

/**
 * The host this page was served on, set by this Worker on every proxied API call (the visitor's own value is
 * dropped first): how the API's venue imagery proxy knows the custom domain (services/venue/facilities
 * map-imagery-core.ts CUSTOM_HOST_HEADER, ACA-1914). The API still checks it is the caller's academy's.
 */
export const CUSTOM_HOST_HEADER = "x-academorix-custom-host";

/**
 * The client's address for the API's per-IP limits (a Worker subrequest has its own). The API
 * honours the forwarded address only with `edgeProof` (the Worker's `EDGE_WORKER_SHARED_SECRET`
 * binding, never a file value); unset, it limits by the Worker's own address.
 */
const clientIpHeaders = (req: Request, edgeProof?: string): Record<string, string> => {
  const ip = req.headers.get("cf-connecting-ip");
  return ip && edgeProof ? { "x-forwarded-for": ip, [EDGE_PROOF_HEADER]: edgeProof } : {};
};

/** `/auth/start`: begin the PKCE round trip through the sign-in host. */
export async function startSignIn(url: URL, apex: string = APEX): Promise<Response> {
  const verifier = randomUrl(48);
  const state = randomUrl(24);
  const next = safePath(url.searchParams.get("next"));
  const q = new URLSearchParams({
    return: url.hostname.toLowerCase(),
    state,
    code_challenge: await pkceChallenge(verifier),
  });
  // `.` separates the parts: none of them can contain one (base64url, and a validated path is
  // encoded).
  const pkce = `${state}.${verifier}.${encodeURIComponent(next).replace(/\./g, "%2E")}`;
  return redirect(`https://${authHost(apex)}/custom-host?${q}`, [
    cookie(PKCE_COOKIE, pkce, PKCE_TTL_S),
  ]);
}

/** `/auth/callback`: exchange the one-time code for this host's session cookie. */
export async function finishSignIn(
  req: Request,
  url: URL,
  apiOrigin: string,
  edgeProof?: string,
): Promise<Response> {
  const [state, verifier, rawNext] = (readCookie(req, PKCE_COOKIE) ?? "").split(".");
  const code = url.searchParams.get("code");
  const clear = cookie(PKCE_COOKIE, "", 0);
  // Not /sign-in: that would start the round trip again and could loop.
  const again = () => redirect("/session-expired", [clear]);
  if (!state || !verifier || !code || url.searchParams.get("state") !== state) return again();
  const res = await fetch(`${apiOrigin}/identity/custom-host/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json", ...clientIpHeaders(req, edgeProof) },
    body: JSON.stringify({ host: url.hostname.toLowerCase(), code, codeVerifier: verifier }),
  });
  if (!res.ok) return again();
  const { token, expiresAt } = (await res.json()) as { token?: string; expiresAt?: string };
  if (!token || !/^[\w-]+$/.test(token)) return again();
  const maxAge = Math.max(0, Math.floor((Date.parse(expiresAt ?? "") - Date.now()) / 1000));
  let next = "/";
  try {
    next = safePath(decodeURIComponent(rawNext ?? ""));
  } catch {
    // a mangled cookie lands on the dashboard
  }
  // The return page (board AuthRealmStates C) says who is signed in here, then opens `next`.
  return redirect(`${RETURN_PATH}?next=${encodeURIComponent(next)}`, [
    clear,
    cookie(SESSION_COOKIE, token, maxAge || 3600),
  ]);
}

/** `/api/*`: forward to the API with this host's session as the bearer; no cookies either way. */
export async function proxyApi(
  req: Request,
  url: URL,
  apiOrigin: string,
  edgeProof?: string,
): Promise<Response> {
  // CSRF: a write must come from this host's own pages (SameSite=Lax already keeps the cookie
  // off cross-site posts; this refuses a same-site attacker too). A WebSocket handshake is a GET
  // that carries the cookie, so it is checked too (the Origin header is dropped below).
  const origin = req.headers.get("origin");
  const guarded =
    !["GET", "HEAD", "OPTIONS"].includes(req.method) ||
    req.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (guarded && origin && origin !== url.origin) return new Response(null, { status: 403 });
  const headers = new Headers(req.headers);
  headers.delete("cookie");
  headers.delete("origin");
  headers.delete("referer");
  // A visitor can send these two headers themselves: drop them, then set only what we vouch for.
  headers.delete("x-forwarded-for");
  headers.delete(EDGE_PROOF_HEADER);
  // Cloudflare reads a same-zone subrequest's CF-Connecting-IP from x-real-ip: never the visitor's
  // own value, always the address the edge saw for this request.
  headers.delete("x-real-ip");
  // The API reads the page's host from this header (the Origin and Referer are dropped above): only
  // ever the host this request reached, never a value the visitor sent (ACA-1914, venue imagery).
  headers.delete(CUSTOM_HOST_HEADER);
  headers.set(CUSTOM_HOST_HEADER, url.hostname.toLowerCase());
  const connecting = req.headers.get("cf-connecting-ip")?.trim();
  if (connecting) headers.set("x-real-ip", connecting);
  for (const [k, v] of Object.entries(clientIpHeaders(req, edgeProof))) headers.set(k, v);
  const token = readCookie(req, SESSION_COOKIE);
  // An operator's support session sends its own bearer (lib/support-session.ts); keep it.
  if (token && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`);
  const target = `${apiOrigin}${url.pathname.slice(API_PREFIX.length) || "/"}${url.search}`;
  const res = await fetch(target, {
    method: req.method,
    headers,
    // Buffered: API bodies are small JSON (files go to signed storage URLs, never through here).
    body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer(),
    redirect: "manual",
  });
  if (res.status === 101) return res; // WebSocket upgrade (presence, live boards)
  const out = new Response(res.body, res);
  out.headers.delete("set-cookie");
  return out;
}

/** Sign-up and password screens live on the sign-in host only; sign-in itself goes by PKCE. */
const ON_AUTH_HOST = new Set(["/sign-up", "/forgot-password", "/reset-password"]);

/** The custom host's own routes, or null to serve the SPA. */
export async function customHostRoute(
  req: Request,
  url: URL,
  apiOrigin: string | undefined,
  apex: string = APEX,
  edgeProof?: string,
): Promise<Response | null> {
  if (!isCustomHost(url.hostname)) return null;
  const route = url.pathname.replace(/\/+$/, "") || "/";
  if (route === API_PREFIX || route.startsWith(`${API_PREFIX}/`))
    return apiOrigin
      ? proxyApi(req, url, apiOrigin, edgeProof)
      : new Response(null, { status: 503 });
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const next = encodeURIComponent(safePath(url.searchParams.get("next")));
  if (route === "/sign-in") return redirect(`/auth/start?next=${next}`);
  if (route === "/auth/start") return startSignIn(url, apex);
  if (route === "/auth/callback")
    return apiOrigin
      ? finishSignIn(req, url, apiOrigin, edgeProof)
      : new Response(null, { status: 503 });
  if (ON_AUTH_HOST.has(route))
    return redirect(`https://${authHost(apex)}${url.pathname}${url.search}`);
  return null;
}
