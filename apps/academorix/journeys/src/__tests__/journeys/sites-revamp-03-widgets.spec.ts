import { expect, test } from "@playwright/test";

import { startEmbedHost, framingOf } from "../support/sites-revamp/embed-host";
import { ELITE_SITE } from "../support/sites-revamp/env";

/*
 * Sites revamp, journey 3: an academy's widgets on another website's page.
 *
 * Needs the sites running with SITES_WIDGETS=on (every embed path is a 404 otherwise). The frames
 * only OPEN when the app runs behind the Worker entry with SITES_EMBED_FRAMING=dev:
 *
 *   cd apps/sites/renderer && ACADEMORIX_API_URL=http://127.0.0.1:3161 ACADEMORIX_APP_ENV=development \
 *     SITES_WIDGETS=on SITES_EMBED_FRAMING=dev pnpm run preview:cf     (opennextjs-cloudflare preview)
 *
 * Under `next dev` the Worker entry never runs, so every path keeps `frame-ancestors 'none'`: the
 * "frames open" test skips there, and the "fallback" test (what a visitor sees then) runs instead.
 */

let host: { origin: string; stop: () => Promise<void> };
test.beforeAll(async () => {
  host = await startEmbedHost(ELITE_SITE);
});
test.afterAll(async () => {
  await host?.stop();
});

test.describe("embed a widget on a host page", () => {
  test("the widgets are on, the loader and the frame are served without a cookie", async () => {
    const frame = await fetch(`${ELITE_SITE}/~embed/timetable?v=1&id=w1`);
    expect(frame.status, "SITES_WIDGETS=on? every embed path is a 404 when it is off").toBe(200);
    expect(frame.headers.get("set-cookie")).toBeNull();

    const loader = await fetch(`${ELITE_SITE}/embed/v1/loader.js`);
    expect(loader.status).toBe(200);
    expect(loader.headers.get("content-type")).toMatch(/javascript/);

    const words = await fetch(`${ELITE_SITE}/embed/v1/words?lang=ar`);
    expect(words.status).toBe(200);
    expect(words.headers.get("set-cookie")).toBeNull();
  });

  test("an unknown widget is a plain 404", async () => {
    const res = await fetch(`${ELITE_SITE}/~embed/not-a-widget?v=1`);
    expect(res.status).toBe(404);
  });

  test("frames open on the host page, in a sandboxed titled iframe", async ({ page }) => {
    const probe = await framingOf(ELITE_SITE, host.origin);
    test.skip(
      !probe.framableByHost,
      "the sites run under `next dev`, which never runs the Worker entry, so the frame keeps " +
        "`frame-ancestors 'none'`. Start them with SITES_WIDGETS=on SITES_EMBED_FRAMING=dev behind " +
        "the Worker: `cd apps/sites/renderer && ACADEMORIX_API_URL=http://127.0.0.1:3161 " +
        "ACADEMORIX_APP_ENV=development SITES_WIDGETS=on SITES_EMBED_FRAMING=dev pnpm run preview:cf`",
    );
    await page.goto(host.origin);
    // The loader's iframe sits in a closed shadow root: find it through the page's frames.
    await expect
      .poll(() => page.frames().some((f) => f.url().includes("/~embed/timetable")), {
        timeout: 20_000,
      })
      .toBe(true);
    const frame = page.frames().find((f) => f.url().includes("/~embed/timetable"));
    await expect(frame?.locator("h1,h2,h3").first() ?? page.locator("never")).toBeVisible();
    // The host page's own serif type never reaches the widget.
    const font = await frame?.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(font ?? "").not.toMatch(/Georgia/i);
  });

  test("when a frame cannot open, the host page keeps the academy's own link", async ({ page }) => {
    const probe = await framingOf(ELITE_SITE, host.origin);
    test.skip(probe.framableByHost, "frames open here: the host-page test covers this setup");
    const blocked: string[] = [];
    page.on("requestfailed", (r) => {
      if (r.url().includes("/~embed/")) blocked.push(r.failure()?.errorText ?? "");
    });
    await page.goto(host.origin);
    // 4 s without the frame's ready message: the panel above the link; the link itself stays.
    await page.waitForTimeout(5_000);
    const link = page.getByRole("link", { name: /Training times at Elite Sports Academy/ }).first();
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", `${ELITE_SITE}/timetable`);
    expect(blocked.length, "the browser refused to frame the widget").toBeGreaterThan(0);
    expect(blocked.every((e) => /BLOCKED_BY_RESPONSE/.test(e))).toBe(true);
  });
});
