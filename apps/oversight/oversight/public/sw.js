/*
 * The Oversight service worker (hand-written, no dependency). It does one job: the app opens, and the
 * inspector's pages load, when the phone has no connection. It keeps the APP and nothing of anyone's:
 *
 *   keeps     the shell (the page every address answers with), the hashed files under /assets (cache-first,
 *             they never change under one name), the fonts, crests and icons (stale-while-revalidate)
 *   never     an /api answer, a /auth address, a request that is not a GET, another host (the object store
 *             where a signed link points lives on another host), and any address that carries a signature
 *             (X-Amz-Signature, Signature, token, expires ...). What an official reads and does is the
 *             app's own: the visit pack and the outbox live in IndexedDB under the app's own rules
 *             (src/functions/visit-pack.function.ts, src/functions/outbox-store.function.ts), never here
 *   version   the cache is named for the build (the page registers `/sw.js?v=<build id>`): a new build
 *             makes a new cache and the old ones are deleted when the new worker takes over. A new
 *             worker waits until the last open page of the old one is closed, or until the page itself
 *             asks it to take over (a `SKIP_WAITING` message, then the page reloads): a page that is
 *             open is never given files of another build under it without reloading
 *   sign-out  needs nothing: there is no personal data here to forget
 *
 * It is registered in a production build only (src/functions/pwa.function.ts). `routeOf` is pure and is also exported for
 * the node test (src/functions/__tests__/pwa.test.ts runs this file in a sandbox); the listeners below run only inside a
 * worker.
 */

const PREFIX = "oversight-";
const SHELL_KEY = "/shell";
const PRECACHE = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/favicon.ico",
  "/boot.js",
  "/fonts/kit-arabic.css",
  "/fonts/kit-scripts.css",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];
/** Addresses that are signed links or carry a secret in their query. */
const SIGNED = /[?&](x-amz-[a-z0-9-]+|x-goog-[a-z0-9-]+|signature|sig|token|expires|code|state)=/i;
const STATIC_FILES = new Set(["/manifest.webmanifest", "/favicon.svg", "/favicon.ico", "/boot.js"]);

/** The cache of one build. */
function cacheName(version) {
  return `${PREFIX}${version}`;
}

/**
 * What to do with a request: `network` (leave it alone), `shell` (a page: the network, the kept shell when
 * there is none), `asset` (a hashed file: cache first) or `static` (a file that may change: kept copy
 * first, refreshed behind it).
 */
function routeOf(request, origin) {
  if (request.method !== "GET") return "network";
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return "network";
  }
  if (url.origin !== origin) return "network";
  if (/^\/(api|auth)(\/|$)/.test(url.pathname)) return "network";
  if (SIGNED.test(url.search)) return "network";
  if (url.pathname === "/sw.js" || url.pathname === "/build.json") return "network";
  if (request.mode === "navigate") return "shell";
  if (url.pathname.startsWith("/assets/")) return "asset";
  if (/^\/(fonts|crests|people|icons)\//.test(url.pathname) || STATIC_FILES.has(url.pathname))
    return "static";
  return "network";
}

/** The files the shell page names under /assets, so the first offline start has its scripts and styles. */
function assetsOf(html) {
  const found = new Set();
  for (const match of html.matchAll(/["'(](\/assets\/[^"')\s?#]+)/g)) found.add(match[1]);
  return [...found];
}

/** A response worth keeping: a plain 200 that was not redirected. */
function keepable(response) {
  return Boolean(response) && response.status === 200 && !response.redirected;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { cacheName, routeOf, assetsOf, keepable, PREFIX, SHELL_KEY, PRECACHE, SIGNED };
}

if (
  typeof self !== "undefined" &&
  typeof self.addEventListener === "function" &&
  self.registration
) {
  const version = new URL(self.location.href).searchParams.get("v") || "dev";
  const current = cacheName(version);

  self.addEventListener("install", (event) => {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(current);
        // The shell first: it names the files the first offline start needs.
        const shell = await fetch("/", { credentials: "same-origin" });
        if (keepable(shell)) {
          const copy = shell.clone();
          await cache.put(SHELL_KEY, shell);
          const html = await copy.text();
          await Promise.all(
            assetsOf(html).map((address) => cache.add(address).catch(() => undefined)),
          );
        }
        await Promise.all(PRECACHE.map((address) => cache.add(address).catch(() => undefined)));
      })(),
    );
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(
      (async () => {
        for (const name of await caches.keys())
          if (name.startsWith(PREFIX) && name !== current) await caches.delete(name);
        await self.clients.claim();
      })(),
    );
  });

  self.addEventListener("message", (event) => {
    // The page may ask a waiting worker to take over: the "update ready" notice's Reload button, which the
    // page never offers inside the inspector's app (src/functions/pwa.function.ts `updateOfferedOn`). What is unsent lives in
    // IndexedDB and survives the reload.
    if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  });

  self.addEventListener("fetch", (event) => {
    const route = routeOf(event.request, self.location.origin);
    if (route === "network") return;

    if (route === "shell") {
      event.respondWith(
        (async () => {
          try {
            const fresh = await fetch(event.request);
            if (
              keepable(fresh) &&
              (fresh.headers.get("content-type") || "").includes("text/html")
            ) {
              const cache = await caches.open(current);
              await cache.put(SHELL_KEY, fresh.clone());
            }
            return fresh;
          } catch (error) {
            const kept = await (await caches.open(current)).match(SHELL_KEY);
            if (kept) return kept;
            throw error;
          }
        })(),
      );
      return;
    }

    event.respondWith(
      (async () => {
        const cache = await caches.open(current);
        const kept = await cache.match(event.request);
        if (route === "asset") {
          if (kept) return kept;
          const fresh = await fetch(event.request);
          if (keepable(fresh)) await cache.put(event.request, fresh.clone());
          return fresh;
        }
        // static: the kept copy at once, a fresh one behind it for the next time.
        const refresh = fetch(event.request)
          .then(async (fresh) => {
            if (keepable(fresh)) await cache.put(event.request, fresh.clone());
            return fresh;
          })
          .catch(() => undefined);
        if (kept) {
          event.waitUntil(refresh);
          return kept;
        }
        const fresh = await refresh;
        if (fresh) return fresh;
        return Response.error();
      })(),
    );
  });
}
