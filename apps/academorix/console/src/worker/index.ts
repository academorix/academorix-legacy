// Console Worker (backlog 11.9): serves the SPA assets and rewrites only the head meta of the
// public routes from a fixed table. Never reads the URL's query/token or any per-link data, so
// nothing about a child, amount or document can reach og:*. Everything else keeps index.html's
// noindex + generic card. Before that it applies the production host map and adds the security
// headers (hosts.ts, ADR 0014 §1 / §9). On an academy's custom domain it also runs the PKCE
// sign-in and the same-origin API proxy (custom-host.ts, ADR 0014 §4). On workers.dev (dev and
// pull-request previews) it serves the API under its own origin (same-origin-api.ts). On staging it
// forwards only Dev tools' two prefixes to the API, after verifying the Cloudflare Access token
// itself (dev-tools-proxy.ts, access-jwt.ts); production forwards neither. A product app that owns a
// path prefix (Venue at `/venue`, ADR 0079 decision 2) is forwarded to its own Worker by service
// binding, after the host steps and the custom-host step and before the console's own page.
import { appLinks } from "./app-links.ts";
import { credentialRedirectResponse, legacyCredentialParts } from "./credential-links.ts";
import { customHostRoute } from "./custom-host.ts";
import { oauthProxy } from "./oauth-proxy.ts";
import { devToolsProxy, devToolsProxyOn } from "./dev-tools-proxy.ts";
import { productAppOf, type ProductApp } from "../functions/product-apps.function.ts";
import {
  APEX,
  appHostRedirect,
  assetCachePolicy,
  hostRedirect,
  nothingHerePage,
  referrerPolicyFor,
  SECURITY_HEADERS,
  slugMoveRedirect,
  slugMoveUrl,
  stripeConnectReturn,
  reservedHost,
  shareImageUrl,
  workspaceLabel,
} from "./hosts.ts";
import { sameOriginApi, sameOriginApiOn } from "./same-origin-api.ts";

/** A Worker reached through a service binding. */
interface Forward {
  fetch(req: Request): Promise<Response>;
}

interface Env extends Partial<Record<ProductApp["binding"], Forward>> {
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** This environment's base domain (wrangler.jsonc `vars`); "" = no host map. */
  APEX?: string;
  /** The Encore API origin the custom-host proxy forwards to (wrangler.jsonc `vars`). */
  API_ORIGIN?: string;
  /** "same-origin": serve the API at `/api` on this host (dev and previews on workers.dev only). */
  API_PROXY?: string;
  /** "on": forward only `/api/dev/*` and `/api/auth/dev/*` to API_ORIGIN (staging, dev-tools-proxy.ts). */
  DEV_TOOLS_PROXY?: string;
  /** `<team>.cloudflareaccess.com`: whose Access tokens the Dev tools proxy accepts (access-jwt.ts). */
  CF_ACCESS_TEAM_DOMAIN?: string;
  /**
   * The Access application's AUD tag the Dev tools proxy requires, passed at deploy time from
   * Infisical `/ci` (never in wrangler.jsonc); missing, empty or `__unset__` = every call refused.
   */
  CF_ACCESS_AUD?: string;
  /** Worker secret binding, set by the owner: proves to the API that a forwarded client IP is ours. */
  EDGE_WORKER_SHARED_SECRET?: string;
  /**
   * The phone app's signing certificates (`AB:CD:…`, comma-separated; public values, a Worker var),
   * for the sign-in host's `assetlinks.json` (app-links.ts); unset = 404, links open in the browser.
   */
  ANDROID_CERT_SHA256?: string;
}

export interface PublicMeta {
  title: string;
  description: string;
}

// Titles for the public routes' share cards. No console page is indexable on any host (SEO audit
// C2): sign-in and sign-up have no search value, and a staging or academy custom host must never
// be listed. The shell's `noindex, nofollow` is left as it is; `public/robots.txt` disallows all.
export const PUBLIC_META: Record<string, PublicMeta> = {
  "/sign-in": {
    title: "Sign in | Academorix",
    description: "Sign in to your academy console.",
  },
  "/sign-up": {
    title: "Create your academy | Academorix",
    description: "Set up your academy on Academorix.",
  },
  "/forgot-password": {
    title: "Reset your password | Academorix",
    description: "Request a password reset link.",
  },
  "/reset-password": {
    title: "Set a new password | Academorix",
    description: "Choose a new password.",
  },
  "/invite/accept": {
    title: "Accept your invitation | Academorix",
    description: "Join your academy on Academorix.",
  },
};

export function metaFor(pathname: string): PublicMeta | undefined {
  return PUBLIC_META[pathname.replace(/\/+$/, "") || "/"];
}

function secured(res: Response, pathname = "/"): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  out.headers.set("Referrer-Policy", referrerPolicyFor(pathname));
  // Marks every answer of this Worker, so the deploy's host check (packages/academorix/cli/src/core/scripts/deploy/cf-host-routes.script.mjs)
  // can tell when another app's host is caught by the console's catch-all routes (ACA-2032).
  out.headers.set("X-Academorix-App", "console");
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // ACA-2952 v1: an old link with its credential in the path or query, split into its clean address
    // and the fragment that carries the credential. Every host move below (the retired app. host, an
    // academy's old slug, the auth / console host map) then redirects the CLEAN address with the
    // credential in the fragment: ONE no-store 302, never a Location with the value in its path or query.
    const moved = legacyCredentialParts(url);
    const target = moved ? moved.clean : url;
    const hop = (location: string, status: 301 | 302, pathname = "/"): Response =>
      moved
        ? secured(credentialRedirectResponse(location, moved.fragment), moved.clean.pathname)
        : secured(Response.redirect(location, status), pathname);
    // The retired app. host (owner 25 Nov): a permanent move to console., path and query kept,
    // before anything else runs on it.
    const retired = appHostRedirect(target, (env.APEX ?? APEX).toLowerCase());
    if (retired) return hop(retired.location, retired.status);
    // A reserved host whose own app is not attached yet (help., oversight-demo., …) is not an
    // academy: answer a 404 "Nothing here" page instead of the sign-in (ACA-2032, ACA-1603).
    if (reservedHost(url, (env.APEX ?? APEX).toLowerCase())) {
      const nothing = nothingHerePage((env.APEX ?? APEX).toLowerCase());
      return secured(
        new Response(nothing.html, {
          status: nothing.status,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, max-age=300",
          },
        }),
      );
    }
    // The OAuth authorization server's machine endpoints on the sign-in host (ACA-2714).
    const oauth = await oauthProxy(req, url, env.API_ORIGIN, env.EDGE_WORKER_SHARED_SECRET);
    if (oauth) return secured(oauth, url.pathname);
    // The phone app's link files on the sign-in host (ACA-2726): its consent link opens the app.
    const links = appLinks(url, (env.APEX ?? APEX).toLowerCase(), env.ANDROID_CERT_SHA256);
    if (links) return secured(links, url.pathname);
    if (sameOriginApiOn(env.API_PROXY)) {
      const proxied = await sameOriginApi(req, url, env.API_ORIGIN, env.EDGE_WORKER_SHARED_SECRET);
      // A WebSocket upgrade can't be re-wrapped; it passes through untouched.
      if (proxied) return proxied.status === 101 ? proxied : secured(proxied);
    } else if (devToolsProxyOn(env.DEV_TOOLS_PROXY, env.API_ORIGIN)) {
      const proxied = await devToolsProxy(
        req,
        url,
        env.API_ORIGIN,
        env.EDGE_WORKER_SHARED_SECRET,
        fetch,
        { teamDomain: env.CF_ACCESS_TEAM_DOMAIN, aud: env.CF_ACCESS_AUD },
      );
      if (proxied) return secured(proxied);
    }
    const stripe = stripeConnectReturn(url, env.API_ORIGIN);
    if (stripe) return secured(Response.redirect(stripe.location, stripe.status));
    const apex = (env.APEX ?? APEX).toLowerCase();
    const label = workspaceLabel(url, apex);
    const renamed = label
      ? slugMoveRedirect(target, (await slugMovedTo(label, apex)) ?? label, apex)
      : null;
    if (renamed) {
      // ACA-2952 v1: an old credential link is never cached (hop: no-store), not even for 5 minutes.
      if (moved) return hop(renamed.location, renamed.status);
      const res = secured(Response.redirect(renamed.location, renamed.status));
      // A bare 301 is cached forever; a slug taken back would then loop.
      res.headers.set("Cache-Control", "public, max-age=300");
      return res;
    }
    const hostMove = hostRedirect(target, apex);
    if (hostMove) return hop(hostMove.location, hostMove.status);
    // ACA-2952: an old link with its credential in the path or query gets ONE no-store redirect to the
    // fragment form (credential-links.ts), before any page is served. Nothing is logged.
    if (moved) return hop(moved.path, 302);
    const own = await customHostRoute(
      req,
      url,
      env.API_ORIGIN,
      apex || APEX,
      env.EDGE_WORKER_SHARED_SECRET,
    );
    // A WebSocket upgrade can't be re-wrapped; it passes through untouched.
    if (own) return own.status === 101 ? own : secured(own);
    // ADR 0079 decision 2: a product app's prefix (`/venue` and `/venue/…`, exact) goes to its own Worker, whose
    // answer gets the console's headers like any page. No binding (a preview or a host the app is not wired to):
    // the console answers as before and its `<prefix>/*` stub shows the not-found page instead of looping.
    const product = productAppOf(url.pathname);
    const forward = product ? env[product.binding] : undefined;
    if (forward) {
      const answer = await forward.fetch(req);
      // A WebSocket upgrade can't be re-wrapped; it passes through untouched.
      return answer.status === 101 ? answer : secured(answer, url.pathname);
    }
    return secured(await page(req, env, url), url.pathname);
  },
};

/**
 * The academy's new slug when `label` is an address it left in the last 90 days, else null.
 * Cached at the edge for 5 minutes; any failure serves the page as before (never blocks it).
 */
async function slugMovedTo(label: string, apex: string): Promise<string | null> {
  try {
    const res = await fetch(slugMoveUrl(label, apex), {
      cf: { cacheTtl: 300, cacheEverything: true },
      signal: AbortSignal.timeout(1500),
    } as RequestInit);
    if (!res.ok) return null;
    const body = (await res.json()) as { slug?: unknown };
    return typeof body.slug === "string" ? body.slug : null;
  } catch {
    return null;
  }
}

function withCachePolicy(pathname: string, res: Response): Response {
  if (!res.ok) return res;
  const policy = assetCachePolicy(pathname, res.headers.get("content-type"));
  if (policy.notFound)
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": policy.cacheControl, "Content-Type": "text/plain" },
    });
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", policy.cacheControl);
  return out;
}

/**
 * The asset. Every HTML page gets an absolute share image on this host; the public routes also
 * get their own title and description.
 */
async function page(req: Request, env: Env, url: URL): Promise<Response> {
  const res = withCachePolicy(url.pathname, await env.ASSETS.fetch(req));
  if (!res.headers.get("content-type")?.includes("text/html")) return res;
  const content = (v: string) => ({ element: (e: Element) => void e.setAttribute("content", v) });
  const image = shareImageUrl(url);
  const rewriter = new HTMLRewriter()
    .on('meta[property="og:image"]', content(image))
    .on('meta[name="twitter:image"]', content(image));
  const meta = metaFor(url.pathname);
  if (!meta) return rewriter.transform(res);
  return rewriter
    .on("title", { element: (e) => void e.setInnerContent(meta.title) })
    .on('meta[name="description"]', content(meta.description))
    .on('meta[property="og:title"]', content(meta.title))
    .on('meta[name="twitter:title"]', content(meta.title))
    .on('meta[property="og:description"]', content(meta.description))
    .on('meta[name="twitter:description"]', content(meta.description))
    .on('meta[name="robots"]', content("noindex, nofollow"))
    .transform(res);
}
