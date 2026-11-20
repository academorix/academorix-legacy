// The Oversight authority-host Worker. It serves the SPA's static files and, on an authority's own host
// (`oversight.<authority>.example`), does the three things a static page cannot (README.md, "The
// authority host"):
//
//   /auth/start, /auth/callback   the sign-in round trip through the Academorix sign-in host (auth.ts)
//   /auth/invitation              a new official's hand-off to the sign-in host to accept an invitation
//   /api/*                        the same-origin proxy to the API with the host session as bearer (proxy.ts)
//   everything else               the assets, `index.html` for any page address, with the security headers
//
// Pure fetch-handler functions: they run under wrangler and under Node's test runner. The API origin and
// the sign-in host's origin are environment bindings (wrangler.jsonc `vars`); the only secret binding is
// the optional EDGE_WORKER_SHARED_SECRET, set by the owner and never written in a file.

import { finishSignIn, startInvitation, startSignIn } from "./auth.ts";
import { assetCachePolicy, secured } from "./headers.ts";
import { cleanHost, originOf } from "./hosts.ts";
import { API_PREFIX, proxyApi } from "./proxy.ts";

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** The Encore API's origin (`https://api.academorix.com`). */
  API_ORIGIN?: string;
  /** The Academorix sign-in host's origin (`https://auth.academorix.com`). */
  AUTH_ORIGIN?: string;
  /** `local`, `staging` or `production`, for logs and the README; no behaviour depends on it. */
  ENVIRONMENT?: string;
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

export async function handle(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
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
    if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "Method not allowed");
    if (!api || !auth) return plain(503, "Not configured");
    const cfg = {
      API_ORIGIN: api,
      AUTH_ORIGIN: auth,
      EDGE_WORKER_SHARED_SECRET: env.EDGE_WORKER_SHARED_SECRET,
    };
    if (route === "/auth/invitation") return startInvitation(url, cfg, f);
    return route === "/auth/start" ? startSignIn(req, url, cfg, f) : finishSignIn(req, url, cfg, f);
  }
  // `/auth/*` has no other route of ours (the sign-in host's pages live on its own host).
  if (route.startsWith("/auth/")) return plain(404, "Not found");

  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "Method not allowed");
  return withCachePolicy(url.pathname, await env.ASSETS.fetch(req));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    return secured(await handle(req, env));
  },
};
