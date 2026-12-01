// Ops console Worker (ADR-0015, ADR-0014 §4): serves the SPA and proxies `/api/*` to the Encore API,
// keeping the operator session in host-only `__Host-ops.*` cookies. Upstream cookies are renamed
// under that prefix on the way down; on the way up ONLY those are forwarded (prefix removed), so an
// academy cookie scoped to academorix.com never reaches the API through `ops.`. The session token
// header is dropped: the page never holds a token.
import { accessRefusal, checkAccess, type AccessDecision, type AccessEnv } from "./access.ts";
import {
  apiHealthy,
  BREAK_GLASS_PATH,
  checkBreakGlass,
  type BreakGlassEnv,
} from "./break-glass.ts";
import {
  type ApiCall,
  handleBreakGlass,
  handleMaintenance,
  type MaintenanceKv,
  refusal,
} from "./maintenance.ts";
import { withOpsClaim } from "./ops-claim.ts";
import { withoutShadowedExpiries } from "./set-cookie.ts";

interface Env extends AccessEnv, BreakGlassEnv {
  /** The secret the Worker signs the Ops claim with (the API holds the same one); a Worker secret, never in the repo. */
  OPS_CLAIM_SECRET?: string;
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** The Encore API origin, e.g. https://api.academorix.com (wrangler.jsonc `vars`). */
  API_ORIGIN: string;
  /**
   * ACA-2928: the maintenance switch, the edge Worker's KV namespace (wrangler.jsonc). Absent in an
   * environment without it: `/ops-maintenance` then reads "not configured" and refuses a switch.
   */
  MAINTENANCE?: MaintenanceKv;
}

export const COOKIE_PREFIX = "__Host-ops.";
const KEEP_ATTRS = new Set(["max-age", "expires"]);

/** An upstream `Set-Cookie` → a host-only, strict, prefixed cookie (Domain / SameSite replaced). */
export function rewriteSetCookie(header: string): string {
  const [pair = "", ...attrs] = header.split(";").map((p) => p.trim());
  const kept = attrs.filter((a) => KEEP_ATTRS.has((a.split("=")[0] ?? "").trim().toLowerCase()));
  return [
    `${COOKIE_PREFIX}${pair}`,
    "Path=/",
    "Secure",
    "HttpOnly",
    "SameSite=Strict",
    ...kept,
  ].join("; ");
}

/**
 * One upstream answer's cookies as Ops sends them (ACA-2707): each renamed host-only, then never a
 * set and a delete for one name. Renaming drops `Domain`, so the shared session cookie and an
 * expiry of a host-only copy with the same upstream name become one `__Host-ops.` cookie; the
 * browser would apply the set, then the delete, and the sign-in that made the session lost it.
 */
export function rewriteSetCookies(headers: readonly string[], now: number = Date.now()): string[] {
  return withoutShadowedExpiries(headers.map(rewriteSetCookie), now);
}

/** What `proxy` fetches the API with (the global `fetch` by default; a stand-in in tests). */
export type Upstream = (input: URL, init: RequestInit) => Promise<Response>;

/** The browser's `Cookie` header → only our prefixed cookies, prefix removed; null when none. */
export function upstreamCookie(header: string | null): string | null {
  if (!header) return null;
  const ours = header
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p.startsWith(COOKIE_PREFIX))
    .map((p) => p.slice(COOKIE_PREFIX.length));
  return ours.length ? ours.join("; ") : null;
}

export async function proxy(
  req: Request,
  apiOrigin: string,
  f: Upstream = fetch,
): Promise<Response> {
  const url = new URL(req.url);
  const target = new URL(url.pathname.replace(/^\/api/, "") + url.search, apiOrigin);
  const headers = new Headers(req.headers);
  headers.delete("host");
  const cookie = upstreamCookie(req.headers.get("cookie"));
  if (cookie) headers.set("cookie", cookie);
  else headers.delete("cookie");
  const res = await f(target, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
    redirect: "manual",
  });
  const out = new Headers(res.headers);
  out.delete("set-cookie");
  out.delete("set-auth-token");
  for (const c of rewriteSetCookies(res.headers.getSetCookie())) out.append("set-cookie", c);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

/**
 * Every page of Ops is served with `Referrer-Policy: no-referrer`: the emailed sign-in link lands
 * on `/sign-in/link` (its one-time token rides in the fragment, which is never sent anywhere),
 * and no Ops address should travel to another site in a Referer either.
 */
export function noReferrer(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("referrer-policy", "no-referrer");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * ACA-2928: an API call made for `/ops-maintenance`, with this request's Ops cookies and a fresh Ops
 * claim, through the same proxy as `/api/*` (so a refreshed session cookie comes back renamed).
 */
export function maintenanceApi(
  req: Request,
  access: Extract<AccessDecision, { ok: true }>,
  env: Pick<Env, "API_ORIGIN" | "OPS_CLAIM_SECRET">,
  f: Upstream = fetch,
): ApiCall {
  return async (path, init) => {
    const headers = new Headers(req.headers);
    headers.delete("content-length");
    new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    const inner = new Request(new URL(`/api${path}`, req.url), {
      method: init.method,
      headers,
      body: init.body,
    });
    return proxy(await withOpsClaim(inner, access, env.OPS_CLAIM_SECRET), env.API_ORIGIN, f);
  };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    // ACA-2928 w2c: break-glass is its own Access application on its own path, so its token carries that
    // application's AUD (BREAK_GLASS_ACCESS_AUD), never the Ops one: it is checked instead of the Ops
    // check, on this exact path only. Empty AUD = off (503); a missing or bad token = 403.
    if (new URL(req.url).pathname === BREAK_GLASS_PATH) {
      const bg = await checkBreakGlass(req, env);
      if (!bg.ok) return refusal(bg.code, bg.status);
      return handleBreakGlass(req, env.MAINTENANCE, bg.identity, () => apiHealthy(env.API_ORIGIN));
    }
    // ACA-2141: the Cloudflare Access token is checked before anything else, on every request.
    const access = await checkAccess(req, env);
    if (!access.ok) return accessRefusal(access);
    const { pathname } = new URL(req.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      // ACA-2141: the API gets a signed claim that this request passed Access (and only ours: a client's is dropped).
      // With the check on and no signing secret there is nothing safe to forward: fail closed.
      if ((env.ACCESS_MODE ?? "enforce").toLowerCase() !== "off" && !env.OPS_CLAIM_SECRET?.trim())
        return accessRefusal({ ok: false, status: 503, reason: "ops claim not configured" });
      return proxy(await withOpsClaim(req, access, env.OPS_CLAIM_SECRET), env.API_ORIGIN);
    }
    if (pathname === "/ops-maintenance") {
      // ACA-2928: the maintenance switch (worker/maintenance.ts). The same claim rule as `/api/*`.
      if ((env.ACCESS_MODE ?? "enforce").toLowerCase() !== "off" && !env.OPS_CLAIM_SECRET?.trim())
        return accessRefusal({ ok: false, status: 503, reason: "ops claim not configured" });
      // ACA-2928: every switch needs the API's yes here; break-glass is BREAK_GLASS_PATH above.
      return handleMaintenance(req, env.MAINTENANCE, maintenanceApi(req, access, env));
    }
    return noReferrer(await env.ASSETS.fetch(req));
  },
};
