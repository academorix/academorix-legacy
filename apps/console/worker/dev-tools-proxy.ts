// Dev tools on staging (R1-07; CTO ruling 27 Nov). The staging console is behind Cloudflare Access,
// its API (`staging.api.`) is not: mobile and other clients call it directly. The API's Dev tools
// answer only a request that carries a valid Access token (services/platform/service-kit/test-env-only.ts), and
// Access adds that token (`Cf-Access-Jwt-Assertion`) only to requests for the console's own host.
// So the staging console Worker forwards exactly two prefixes to the API, on its own origin:
//
//   /api/dev/*        GET /dev/demo-accounts (the seed accounts' list)
//   /api/auth/dev/*   POST /auth/dev/seed-sign-in ("Sign in now")
//
// with the Access token, the browser's Origin and its cookies as sent. Nothing else is forwarded:
// every other path, `/api/identity/me` included, is the SPA as before. The session itself is not
// made on this host. "Sign in now" asks for a one-time console hand-off, and the SPA redeems it at
// the API's own host (`POST /auth/console-handoff/redeem`), so the session cookie belongs to the
// API host as after a typed code. A `Set-Cookie` the API answers here is kept only when its
// `Domain` covers this host (a shared cookie domain such as staging-aws's `academorix.online`);
// a host-only cookie of the API's host is dropped, since this host would keep it for itself.
//
// On only where the Worker's `DEV_TOOLS_PROXY` var is "on" (wrangler.jsonc env.staging and
// env.staging-aws), and never towards the production API, whatever the var says. Dev and previews
// keep their whole same-origin `/api` (same-origin-api.ts); production has neither.
//
// The Worker never relies on the edge alone (CTO, 27 Nov): before anything is forwarded it verifies
// the Access token itself (access-jwt.ts) against `CF_ACCESS_TEAM_DOMAIN` (wrangler.jsonc) and
// `CF_ACCESS_AUD`, which only the deploy sets (Infisical `/ci`, `--var`, env.staging only; never in
// wrangler.jsonc). A missing or invalid token, unset config (missing, empty or `__unset__`) or an
// unreachable key endpoint answers 404 `not_found`, as the API's own refusal does, and nothing is
// forwarded.
// The token is still passed on as sent, so the API verifies it again.

import { verifyAccessJwt, type AccessJwtConfig } from "./access-jwt.ts";
import { EDGE_PROOF_HEADER } from "./custom-host.ts";
import { localLocation, SAME_ORIGIN_API_PREFIX } from "./same-origin-api.ts";

/** The only paths this Worker forwards to the API on staging. */
export const DEV_TOOLS_PREFIXES: readonly string[] = [
  `${SAME_ORIGIN_API_PREFIX}/dev/`,
  `${SAME_ORIGIN_API_PREFIX}/auth/dev/`,
];

/** The header Cloudflare Access adds to every request it lets through to this Worker. */
export const CF_ACCESS_JWT_HEADER = "cf-access-jwt-assertion";

/** API origins Dev tools never reach through this Worker (production). */
const PRODUCTION_API_ORIGINS: ReadonlySet<string> = new Set(["https://api.academorix.com"]);

/** Whether this Worker forwards Dev tools' two prefixes (`DEV_TOOLS_PROXY` = "on", not production). */
export function devToolsProxyOn(mode: string | undefined, apiOrigin: string | undefined): boolean {
  if (mode !== "on" || !apiOrigin) return false;
  return !PRODUCTION_API_ORIGINS.has(apiOrigin.trim().replace(/\/+$/, "").toLowerCase());
}

/**
 * Whether `pathname` is one of Dev tools' paths. An encoded dot, slash or backslash is refused, so
 * a path can't step out of the prefix once the API decodes it.
 */
export function devToolsPath(pathname: string): boolean {
  if (/%2e|%2f|%5c|\\/i.test(pathname)) return false;
  return DEV_TOOLS_PREFIXES.some((p) => pathname.startsWith(p));
}

/** Whether a cookie `Domain` attribute value covers `host` (RFC 6265 domain-match). */
function domainCovers(domain: string, host: string): boolean {
  const d = domain.trim().replace(/^\./, "").toLowerCase();
  const h = host.toLowerCase();
  return !!d && (h === d || h.endsWith(`.${d}`));
}

/**
 * The API's `Set-Cookie` as this host may keep it: unchanged when its `Domain` covers this host,
 * else null (a host-only cookie belongs to the API's host, not this one).
 */
export function cookieForHost(header: string, host: string): string | null {
  const domain = header
    .split(";")
    .slice(1)
    .map((part) => /^\s*domain\s*=\s*(.*)$/i.exec(part)?.[1])
    .find((v) => v !== undefined);
  return domain !== undefined && domainCovers(domain, host) ? header : null;
}

/** The refusal for a request without a valid Access token: the API's `not_found`, never cached. */
export function notFound(): Response {
  return new Response(JSON.stringify({ code: "not_found", message: "not found", details: null }), {
    status: 404,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** The Access check's settings and, for tests, its clock. */
export interface DevToolsAccess extends AccessJwtConfig {
  /** Tests: the clock (ms). */
  nowMs?: number;
}

/**
 * Dev tools' paths → the API (prefix removed), or null for any other path (the SPA). The Access
 * token is verified first (`access`; unset = refused); `f` fetches both the team's keys and the API.
 */
export async function devToolsProxy(
  req: Request,
  url: URL,
  apiOrigin: string | undefined,
  edgeProof?: string,
  f: typeof fetch = fetch,
  access: DevToolsAccess = {},
): Promise<Response | null> {
  if (!devToolsPath(url.pathname)) return null;
  // The Worker's own check, before anything else is answered (fails closed).
  const checked = await verifyAccessJwt(
    req.headers.get(CF_ACCESS_JWT_HEADER),
    access,
    f,
    access.nowMs,
  );
  if (!checked.ok) return notFound();
  if (!apiOrigin) return new Response(null, { status: 503 });
  // Two JSON calls; a WebSocket has no business here.
  if (req.headers.get("upgrade")) return new Response(null, { status: 400 });
  const api = apiOrigin.replace(/\/+$/, "");
  const origin = req.headers.get("origin");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && origin && origin !== url.origin)
    return new Response(null, { status: 403 });
  // As sent: cookies, Origin, and the Access token Access put on this request (the API checks it again).
  const headers = new Headers(req.headers);
  headers.delete("host");
  headers.delete("referer");
  headers.delete("x-forwarded-for");
  headers.delete("x-real-ip");
  headers.delete(EDGE_PROOF_HEADER);
  const ip = req.headers.get("cf-connecting-ip")?.trim();
  if (ip && edgeProof) {
    headers.set("x-forwarded-for", ip);
    headers.set(EDGE_PROOF_HEADER, edgeProof);
  }
  const target = `${api}${url.pathname.slice(SAME_ORIGIN_API_PREFIX.length)}${url.search}`;
  const res = await f(target, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer(),
    redirect: "manual",
  });
  const out = new Headers(res.headers);
  out.delete("set-cookie");
  for (const c of res.headers.getSetCookie()) {
    const kept = cookieForHost(c, url.hostname);
    if (kept) out.append("set-cookie", kept);
  }
  // A bearer token never reaches page script on this host.
  out.delete("set-auth-token");
  const location = res.headers.get("location");
  if (location) out.set("location", localLocation(location, api, url.origin));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}
