// The Oversight authority-host Worker. It serves the SPA's static files and, on an authority's own host
// (`oversight.<authority>.example`), does the three things a static page cannot (README.md, "The
// authority host"):
//
//   /auth/start, /auth/callback   the sign-in round trip through the Academorix sign-in host (auth.ts)
//   /auth/invitation              a new official's hand-off to the sign-in host to accept an invitation
//                                 (a POST, the token in the body; ACA-2952 u5)
//   /invitation/<token>           an older invitation link: ONE redirect to /invitation#token= (u5)
//   /api/*                        the same-origin proxy to the API with the host session as bearer (proxy.ts)
//   /manifest.webmanifest         the default manifest with this authority's name and accent (manifest.ts)
//   everything else               the assets, `index.html` for any page address, with the security headers
//
// Pure fetch-handler functions: they run under wrangler and under Node's test runner. The API origin and
// the sign-in host's origin are environment bindings (wrangler.jsonc `vars`); the only secret binding is
// the optional EDGE_WORKER_SHARED_SECRET, set by the owner and never written in a file.

import { finishSignIn, legacyInvitationRedirect, startInvitation, startSignIn } from "./auth.ts";
import {
  assetCachePolicy,
  cspFor,
  isRegisterPage,
  robotsFor,
  robotsTxt,
  secured,
  type HostPolicy,
} from "./headers.ts";
import { cleanHost, originOf, resolveHostPolicy } from "./hosts.ts";
import {
  MANIFEST_CACHE_CONTROL,
  MANIFEST_TYPE,
  manifestFor,
  resolveHostIdentity,
} from "./manifest.ts";
import { API_PREFIX, proxyApi } from "./proxy.ts";

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** The Encore API's origin (`https://api.academorix.com`). */
  API_ORIGIN?: string;
  /** The Academorix sign-in host's origin (`https://auth.academorix.com`). */
  AUTH_ORIGIN?: string;
  /**
   * `local`, `demo`, `staging` or `production`. Only `demo` changes behaviour: a demo host is never indexed,
   * whatever its register says (src/worker/headers.ts `robotsFor`).
   */
  ENVIRONMENT?: string;
  /** The build's id, sent as `X-Oversight-Build` so support can tell which build answered (a deploy variable). */
  BUILD_ID?: string;
  /** Origins the map's style, tiles, glyphs and sprite come from (spaces or commas); CARTO's when unset. */
  MAP_TILE_ORIGINS?: string;
  /** The object store signed file links point to; added to `connect-src` when set. */
  OBJECT_STORE_ORIGIN?: string;
  /** The error reporter's DSN host (ADR 0008, `src/lib/sentry.ts`); added to `connect-src` when set. */
  ERROR_REPORTER_ORIGIN?: string;
  /** Worker secret binding, set by the owner: proves to the API that a forwarded client address is ours. */
  EDGE_WORKER_SHARED_SECRET?: string;
}

const plain = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: { "content-type": "text/plain", "cache-control": "no-store" },
  });

function withCachePolicy(pathname: string, res: Response): Response {
  if (!res.ok) return res;
  const policy = assetCachePolicy(pathname, res.headers.get("content-type"));
  if (policy.notFound) return plain(404, "Not found");
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", policy.cacheControl);
  return out;
}

/** The host's policy, asked only for the addresses that could be indexable (the register's pages, `robots.txt`). */
async function hostPolicyFor(url: URL, env: Env, f: typeof fetch): Promise<HostPolicy | null> {
  const candidate = url.pathname === "/robots.txt" || isRegisterPage(url.pathname);
  const api = originOf(env.API_ORIGIN);
  const host = cleanHost(url.hostname);
  if (!candidate || env.ENVIRONMENT === "demo" || !api || !host) return null;
  return resolveHostPolicy(host, api, f);
}

/** The Worker's answer with the security headers, the indexing rule of this host and page, and the build id. */
export async function handle(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  const url = new URL(req.url);
  const res = await answer(req, env, f);
  const host = await hostPolicyFor(url, env, f);
  return secured(res, {
    pathname: url.pathname,
    csp: cspFor(env),
    robots: robotsFor({ environment: env.ENVIRONMENT, pathname: url.pathname, host }),
    buildId: env.BUILD_ID,
  });
}

async function answer(req: Request, env: Env, f: typeof fetch): Promise<Response> {
  const url = new URL(req.url);
  // The host decides: a request for a name that is not a host name is refused before anything else.
  if (!cleanHost(url.hostname)) return plain(400, "Bad host");
  const route = url.pathname.replace(/\/+$/, "") || "/";
  const api = originOf(env.API_ORIGIN);
  const auth = originOf(env.AUTH_ORIGIN);

  if (route === API_PREFIX || route.startsWith(`${API_PREFIX}/`))
    return api
      ? proxyApi(
          req,
          url,
          { API_ORIGIN: api, EDGE_WORKER_SHARED_SECRET: env.EDGE_WORKER_SHARED_SECRET },
          f,
        )
      : plain(503, "Not configured");

  if (route === "/auth/start" || route === "/auth/callback" || route === "/auth/invitation") {
    // ACA-2952 u5: the invitation hand-off is a form POST (the token in the body); the rest are GETs.
    const allowed = route === "/auth/invitation" ? ["POST"] : ["GET", "HEAD"];
    if (!allowed.includes(req.method)) return plain(405, "Method not allowed");
    if (!api || !auth) return plain(503, "Not configured");
    const cfg = {
      API_ORIGIN: api,
      AUTH_ORIGIN: auth,
      EDGE_WORKER_SHARED_SECRET: env.EDGE_WORKER_SHARED_SECRET,
    };
    if (route === "/auth/invitation") return startInvitation(req, url, cfg, f);
    return route === "/auth/start" ? startSignIn(req, url, cfg, f) : finishSignIn(req, url, cfg, f);
  }
  // `/auth/*` has no other route of ours (the sign-in host's pages live on its own host).
  if (route.startsWith("/auth/")) return plain(404, "Not found");

  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "Method not allowed");
  // ACA-2952 u5: an older invitation link's token in the path leaves the address before the app loads.
  const legacy = legacyInvitationRedirect(url.pathname);
  if (legacy) return legacy;
  // `robots.txt` follows the same decision as `X-Robots-Tag`: allowed only where the register is indexable.
  if (route === "/robots.txt") {
    const indexable = robotsFor({
      environment: env.ENVIRONMENT,
      pathname: "/register",
      host: await hostPolicyFor(url, env, f),
    });
    return new Response(req.method === "HEAD" ? null : robotsTxt(indexable === "index"), {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    });
  }
  if (route === "/manifest.webmanifest") return manifestAnswer(req, url, env, f);
  return withCachePolicy(url.pathname, await env.ASSETS.fetch(req));
}

/**
 * `/manifest.webmanifest`: the default file for every host, with an authority host's own name, short name and
 * published accent (src/worker/manifest.ts). An unknown host, a failed lookup or an unreadable file leaves the
 * default exactly as the assets serve it.
 */
async function manifestAnswer(
  req: Request,
  url: URL,
  env: Env,
  f: typeof fetch,
): Promise<Response> {
  const base = await env.ASSETS.fetch(req);
  const api = originOf(env.API_ORIGIN);
  const host = cleanHost(url.hostname);
  if (!base.ok || !api || !host) return withCachePolicy(url.pathname, base);
  const identity = await resolveHostIdentity(host, api, f);
  if (!identity) return withCachePolicy(url.pathname, base);
  let file: unknown;
  try {
    file = await base.clone().json();
  } catch {
    return withCachePolicy(url.pathname, base);
  }
  if (typeof file !== "object" || file === null || Array.isArray(file))
    return withCachePolicy(url.pathname, base);
  const body = JSON.stringify(manifestFor(file as Record<string, unknown>, identity));
  return new Response(req.method === "HEAD" ? null : body, {
    headers: { "content-type": MANIFEST_TYPE, "cache-control": MANIFEST_CACHE_CONTROL },
  });
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env);
  },
};
