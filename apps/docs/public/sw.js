/*
 * Removes a service worker this host never meant to have (ACA-2092).
 *
 * Before the zone routes were fixed (ACA-2032), the console Worker answered on help hosts and
 * browsers installed its service worker (`/sw.js`) here. That worker keeps serving the console
 * shell from its cache, and a 404 on `/sw.js` does not remove it: browsers keep the old worker
 * when an update check fails. Serving this file instead makes the update succeed with a worker
 * that clears its caches, unregisters itself and reloads the tabs it controlled, so they load
 * the Help Centre from the network. The Help Centre itself registers no service worker.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();
      const tabs = await self.clients.matchAll({ type: "window" });
      for (const tab of tabs) tab.navigate(tab.url);
    })(),
  );
});
