#!/usr/bin/env node
// A local host page for the embeddable widgets (study 03-embed-widgets): a made-up academy's own
// website (scripts/fixtures/embed-host.html) on http://localhost:<port>, a different origin from the
// academy site, with every display widget on it. Development only: never imported by the app,
// never deployed. The frames load only when the site runs with SITES_WIDGETS=on and
// SITES_EMBED_FRAMING=dev, behind the Worker entry (`pnpm preview:cf`): `next dev` alone sends the
// site's `frame-ancestors 'none'` on every path (next.config.mjs headers), so there a visitor sees
// the fallback link and panel, which is also worth seeing.
//
//   node apps/sites/renderer/scripts/embed-host.mjs [port] [site origin]
//   (defaults: 3175, http://elite.localhost:3160)
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "embed-host.html");

/** The test page with the academy site's origin filled in (an origin only: no path, no quote). */
export function hostPage(siteOrigin) {
  const origin = new URL(siteOrigin).origin;
  return readFileSync(FIXTURE, "utf8").replaceAll("{{SITE}}", origin);
}

/** A server answering the test page at `/` and a 404 for anything else. */
export function hostServer(siteOrigin) {
  const page = hostPage(siteOrigin);
  return createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path !== "/") {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      // The loader asks for strict-origin itself; the page's own policy must not matter.
      "referrer-policy": "no-referrer",
    });
    res.end(page);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? 3175);
  const site = process.argv[3] ?? "http://elite.localhost:3160";
  hostServer(site).listen(port, "127.0.0.1", () =>
    console.log(`widget test page on http://localhost:${port} (site ${site})`),
  );
}
