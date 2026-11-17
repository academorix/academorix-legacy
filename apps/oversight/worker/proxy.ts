// `/api/*`: the same-origin proxy. The page calls `/api/<the API's own path>`; this forwards it to the
// API with the host session as the bearer. Nothing travels as a cookie in either direction, so the
// token never reaches page script and the API needs no CORS for an authority host.
//
// What it refuses (everything else is the API's to answer):
//   - a path that is not one an authority host uses (`ALLOWED`): no `/dev/*`, no password or social
//     sign-in under `/auth/`, no `/identity/realm-host/*`, no academy endpoint;
//   - a write whose `Origin` is not this host's own, or that does not carry `X-Oversight-Request`
//     (a custom header cannot be sent by another site without a CORS preflight, which is refused);
//   - a WebSocket upgrade from another origin.

import { clientIpHeaders, EDGE_PROOF_HEADER } from "./auth.ts";
import { clearCookie, readCookie, SESSION_COOKIE } from "./cookies.ts";
import { deviceSessions } from "./sessions.ts";

export const API_PREFIX = "/api";
export const CSRF_HEADER = "x-oversight-request";

/**
 * The API paths an authority host calls. The prefixes are the services' own (`/oversight/*` is
 * services/oversight; `/authority/*`, `/identity/*`, `/auth/*` and `/public/*` are the sign-in
 * session's), narrowed to what the Oversight contract names (`OVERSIGHT_ROUTES`).
 */
export const ALLOWED: readonly RegExp[] = [
  /^\/(oversight|academy|portal|register|authority)\//,
  /^\/public\/sign-in\/context$/,
  /^\/public\/authority\/invitations\/[^/]+$/,
  /^\/identity\/authority\/me$/,
  /^\/identity\/me\/step-up$/,
  /^\/auth\/(list-sessions|revoke-session|revoke-other-sessions|sign-out)$/,
];

/** The API path of an `/api/...` request, or null when it is not one this host may call. */
export function apiPathOf(pathname: string): string | null {
  if (pathname !== API_PREFIX && !pathname.startsWith(`${API_PREFIX}/`)) return null;
  const path = pathname.slice(API_PREFIX.length) || "/";
  // No traversal, no encoded slash or dot segment, no double slash.
  if (/(^|\/)\.\.?(\/|$)|%2e|%2f|%5c|\/\/|\\/i.test(path)) return null;
  return ALLOWED.some((re) => re.test(path)) ? path : null;
}

const WRITE_FREE = new Set(["GET", "HEAD"]);
const noStore = { "cache-control": "no-store" };

/** The refusal an authority host gives for anything it does not serve: the API's own `not_found` shape. */
export const notAvailable = (): Response =>
  new Response(
    JSON.stringify({
      code: "not_found",
      message: "not found",
      details: { fields: [{ field: "code", message: "not_available" }] },
    }),
    { status: 404, headers: { "content-type": "application/json", ...noStore } },
  );

const forbidden = (why: string): Response =>
  new Response(
    JSON.stringify({
      code: "permission_denied",
      message: "request refused",
      details: { fields: [{ field: "code", message: why }] },
    }),
    { status: 403, headers: { "content-type": "application/json", ...noStore } },
  );

/** Whether a write (or a WebSocket handshake) is one of this host's own pages. */
export function sameOriginWrite(req: Request, url: URL): "ok" | "origin" | "csrf" {
  const guarded =
    !WRITE_FREE.has(req.method) || req.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (!guarded) return "ok";
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return "origin";
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return "origin";
  if (req.headers.get(CSRF_HEADER) !== "1") return "csrf";
  return "ok";
}

export interface ProxyEnv {
  API_ORIGIN: string;
  EDGE_WORKER_SHARED_SECRET?: string;
}

/** The request the API gets: no cookie, no origin, no client address of the visitor's own, one bearer. */
export function upstreamHeaders(req: Request, token: string | null, edgeProof?: string): Headers {
  const headers = new Headers(req.headers);
  for (const name of [
    "cookie",
    "origin",
    "referer",
    "host",
    "authorization",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-real-ip",
    EDGE_PROOF_HEADER,
    "sec-fetch-site",
    "sec-fetch-mode",
    "sec-fetch-dest",
  ])
    headers.delete(name);
  // The edge's own view of the visitor, never the visitor's claim.
  const ip = req.headers.get("cf-connecting-ip")?.trim();
  if (ip) headers.set("x-real-ip", ip);
  for (const [k, v] of Object.entries(clientIpHeaders(req, edgeProof))) headers.set(k, v);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (!WRITE_FREE.has(req.method)) headers.set(CSRF_HEADER, "1");
  return headers;
}

export async function proxyApi(
  req: Request,
  url: URL,
  env: ProxyEnv,
  f: typeof fetch = fetch,
): Promise<Response> {
  const path = apiPathOf(url.pathname);
  if (path === null) return notAvailable();
  const verdict = sameOriginWrite(req, url);
  if (verdict !== "ok")
    return forbidden(
      verdict === "origin" ? "origin_not_allowed" : "oversight_request_header_required",
    );
  const token = readCookie(req, SESSION_COOKIE);

  // The devices of the person: the API's list holds every session's bearer, which the page must
  // never see, so this host answers these three itself (sessions.ts).
  if (/^\/auth\/(list-sessions|revoke-session|revoke-other-sessions)$/.test(path)) {
    if (!token) return unauthenticated();
    return deviceSessions(path, req, token, env.API_ORIGIN, f);
  }

  const res = await f(`${env.API_ORIGIN}${path}${url.search}`, {
    method: req.method,
    headers: upstreamHeaders(req, token, env.EDGE_WORKER_SHARED_SECRET),
    // Buffered: API bodies are small JSON (files go to signed storage URLs, never through here).
    body: WRITE_FREE.has(req.method) ? null : await req.arrayBuffer(),
    redirect: "manual",
  });
  if (res.status === 101) return res; // a WebSocket upgrade passes through untouched
  const out = new Response(res.body, res);
  out.headers.delete("set-cookie");
  for (const [k, v] of Object.entries(noStore)) out.headers.set(k, v);
  // A sign-out ends the session: the token goes. A 401 does not clear it: the API says why a session ended
  // (`identity_session_ended`) only on the first call after it did, and the page asks again right after a 401
  // to learn who it is now; the next sign-in sets a new cookie over the dead one.
  if (token && path === "/auth/sign-out" && res.ok)
    out.headers.append("set-cookie", clearCookie(SESSION_COOKIE));
  return out;
}

export const unauthenticated = (): Response =>
  new Response(
    JSON.stringify({
      code: "unauthenticated",
      message: "the request does not have valid authentication credentials for the operation",
      details: { fields: [{ field: "code", message: "identity_invalid_or_missing_credentials" }] },
    }),
    { status: 401, headers: { "content-type": "application/json", ...noStore } },
  );
