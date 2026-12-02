/**
 * The Apps store's host (ACA-2603): apps.academorix.com, served by this Worker as a route group of
 * the landing (`app/[locale]/(apps-store)/store/`). One module for next.config.mjs (the rewrites
 * and redirects below), the store's own pages (`storeUrl`, `storeOpen`) and the tests, so the host,
 * the address segment and the production switch are written once.
 *
 * How a request reaches the store:
 *   - on the store host, every address is the store: `/` is `/en/store`, `/ar` is `/ar/store`,
 *     `/category/x` is `/en/store/category/x` (rewrites, before the landing's own English rewrite);
 *     static files, `/_next`, `/api` and `/.well-known` stay the Worker's own;
 *   - on any other host the store answers at `/store` (dev and the pull-request previews have no
 *     store host); where a store origin is set for the build (`NEXT_PUBLIC_APPS_STORE_URL`, staging
 *     and production) `/store` on the landing's host redirects there, so the store has one address.
 *
 * DNS and the certificate, from the repo's config only (no hand-made record):
 *   - production: apps.academorix.com is a Custom Domain of this Worker (wrangler.jsonc), so
 *     Cloudflare makes the record and the certificate on deploy, and the deploy's host-route step
 *     adds the `<host>/*` exclusion from the console's catch-all route (packages/academorix/cli/src/core/scripts/deploy/cf-host-routes.script.mjs);
 *   - staging: apps-staging.academorix.com is a route the staging edge owns (workers/platform/edge/src/functions/owned.function.ts)
 *     and hands, unchanged, to this Worker's staging build through its WEB binding; the zone's
 *     Universal SSL certificate and wildcard record already cover the one-label host.
 *
 * Plain JavaScript (next.config.mjs reads it without a build step); `hosts.function.d.mts` types it.
 */

/**
 * The store's host per environment (the edge table, deploy-frontends.sh, wrangler.jsonc). Staging is
 * one label under the zone, like every staging host the edge serves (ACA-2171): Universal SSL and
 * the proxied `*.academorix.com` record cover it, where a two-level `staging.apps.` host would need
 * a certificate of its own.
 */
export const APPS_STORE_HOSTS = Object.freeze({
  production: "apps.academorix.com",
  staging: "apps-staging.academorix.com",
});

/** The address segment of the route group: the store's pages live under `/<locale>/store`. */
export const STORE_SEGMENT = "store";

/**
 * Whether the store is open in production. OFF until the owner opens it with the visuals of the
 * published AppsStore boards: production answers 404 on every store address and the landing does
 * not redirect to it. Staging, dev and previews always serve it. The console's install drawer and
 * tenancy's install endpoints read the same switch from `@academorix/domain`
 * (`APPS_STORE_IN_PRODUCTION`, app-install.ts); flip both together (scripts/apps-store-install.test.mjs
 * fails while they differ).
 */
export const APPS_STORE_IN_PRODUCTION = false;

/** Whether the store serves in a build of `appEnv` (`NEXT_PUBLIC_APP_ENV`). */
export function storeOpen(appEnv, inProduction = APPS_STORE_IN_PRODUCTION) {
  return appEnv !== "production" || inProduction === true;
}

/**
 * The store's origin for this build (`NEXT_PUBLIC_APPS_STORE_URL`, no trailing slash), or null when
 * the build has none (dev, previews): the store is then reached at `/store` on the landing's host.
 * Only an https origin on one of the store hosts counts.
 */
export function storeOrigin(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const hosts = Object.values(APPS_STORE_HOSTS);
  if (url.protocol !== "https:" || !hosts.includes(url.hostname)) return null;
  if (url.pathname !== "/" || url.search || url.hash || url.port) return null;
  return `https://${url.hostname}`;
}

/**
 * A store address: `path` is the store's own (`/`, `/category/reach-families`), `prefix` the
 * locale's (`""` for English, `"/ar"`). With a store origin the address is on the store host;
 * without one it is `/store…` on the landing's host.
 */
export function storeUrl(path, prefix, origin) {
  const p = path === "" || path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  if (origin) return `${origin}${`${prefix}${p}` || "/"}`;
  return `${prefix}/${STORE_SEGMENT}${p}`;
}

/**
 * A content link to the store (ACA-2608): `store:/` is the store's home, `store:/category/x` a
 * page of it. Content never stores an environment's origin (as `console:/` links do not): the link is
 * resolved per build with the store origin and the language prefix, and is left out wherever the
 * store does not serve, so no page links to an address that answers 404.
 */
export const STORE_LINK = "store:";

/** The store's home as a content link. */
export const STORE_HOME_HREF = "store:/";

/** Whether `href` is a content link to the store. */
export const isStoreLink = (href) => typeof href === "string" && href.startsWith(STORE_LINK);

/**
 * The address of a store link for this build, or null when the store does not serve here (`open`
 * false: production while `APPS_STORE_IN_PRODUCTION` is off) or `href` is not a store link. The path
 * keeps only what a store page is (no query, no fragment, no `//`).
 */
export function resolveStoreLink(href, prefix, origin, open) {
  if (!open || !isStoreLink(href)) return null;
  const raw = href.slice(STORE_LINK.length) || "/";
  const path = raw.split(/[?#]/)[0] || "/";
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  return storeUrl(path, prefix, origin);
}

/** The host name a visitor reads under a store link ("apps.academorix.com"), or null without an origin. */
export function storeHostName(origin) {
  if (!origin) return null;
  try {
    return new URL(origin).hostname;
  } catch {
    return null;
  }
}

const escapeHost = (host) => host.replaceAll(".", "\\.");

/**
 * The rewrites that make the store host the store (`beforeFiles`, ahead of the landing's own).
 * `prefixes`: the language prefixes of next.config.mjs (every locale but English).
 */
export function storeRewrites(prefixes) {
  const langs = prefixes.join("|");
  const all = [...prefixes, "en"].map((p) => `${p}(?:/|$)`).join("|");
  return Object.values(APPS_STORE_HOSTS).flatMap((host) => {
    const has = [{ type: "host", value: escapeHost(host) }];
    return [
      { source: "/", has, destination: `/en/${STORE_SEGMENT}` },
      { source: `/:locale(${langs})`, has, destination: `/:locale/${STORE_SEGMENT}` },
      {
        // A language's store page, unless the address already names the store.
        source: `/:locale(${langs})/:path((?!${STORE_SEGMENT}(?:/|$))[^.]+)`,
        has,
        destination: `/:locale/${STORE_SEGMENT}/:path`,
      },
      {
        // English, unprefixed: everything but a language, the Worker's own paths and files.
        source: `/:path((?!${all}|${STORE_SEGMENT}(?:/|$)|api/|_next/|\\.well-known/|files/)[^.]+)`,
        has,
        destination: `/en/${STORE_SEGMENT}/:path`,
      },
    ];
  });
}

/**
 * `/store` on the landing's host → the store host, when this build has a store origin and the store
 * is open. Temporary: the target depends on the build, as the console's sign-up redirect does.
 */
export function storeRedirects(prefixes, origin, open) {
  if (!origin || !open) return [];
  const missing = Object.values(APPS_STORE_HOSTS).map((host) => ({
    type: "host",
    value: escapeHost(host),
  }));
  return ["", ...prefixes.map((p) => `/${p}`)].flatMap((l) => [
    {
      source: `${l}/${STORE_SEGMENT}`,
      missing,
      destination: `${origin}${l || "/"}`,
      permanent: false,
    },
    {
      source: `${l}/${STORE_SEGMENT}/:path*`,
      missing,
      destination: `${origin}${l}/:path*`,
      permanent: false,
    },
  ]);
}
