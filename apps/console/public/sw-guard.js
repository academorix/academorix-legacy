/*
 * Imported first into the console service worker (vite.config.ts `workbox.importScripts`).
 * The console runs on console. / app. / <slug>. / staging.console. and academy custom domains,
 * never on our operator or API hosts. Installed on one of those (a routing mistake once served
 * the console on ops.), it removes itself, clears its caches and reloads the tabs it controls.
 */
(() => {
  const host = self.location.hostname;
  if (!/^(staging\.)?(ops|api)\./.test(host)) return;
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (event) => {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
        await self.registration.unregister();
        const tabs = await self.clients.matchAll({ type: "window" });
        for (const tab of tabs) tab.navigate(tab.url);
      })(),
    );
  });
})();
