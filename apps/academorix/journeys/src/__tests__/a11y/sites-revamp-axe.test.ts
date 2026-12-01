import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/*
 * Axe scan (WCAG 2.0/2.1 A+AA, 2.2 AA) of the revamped academy site and one widget frame, in en and
 * ar, light and dark, at 1440 and 390 wide. Report-only: every finding is written to
 * SITES_A11Y_OUT (a JSON file per run) and the test never fails on a violation, so the lead gets the
 * full list. Off unless SITES_REVAMP_A11Y=1 (the console `a11y` project also globs this folder and
 * must not need the sites server). Run:
 *   SITES_REVAMP_A11Y=1 pnpm exec playwright test -c src/__tests__/config/sites-revamp-playwright.config.ts
 * Site: SITES_A11Y_URL (default http://elite.localhost:3160).
 */
const SITE = process.env.SITES_A11Y_URL ?? "http://elite.localhost:3160";
const on = process.env.SITES_REVAMP_A11Y === "1";

const pages = [
  { name: "home", path: "/" },
  { name: "programmes", path: "/programmes" },
  { name: "timetable", path: "/timetable" },
  { name: "trial", path: "/trial" },
  { name: "not-found", path: "/zzz-not-a-page", status: 404 },
  {
    name: "widget-timetable",
    path: "/~embed/timetable?v=1&look=card&theme=auto&id=w1",
    referer: "http://localhost:3175/",
  },
] as const;
const locales = ["en", "ar"] as const;
const schemes = ["light", "dark"] as const;
const sizes = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
] as const;

type Row = {
  key: string;
  id: string;
  impact: string | null | undefined;
  help: string;
  wcag: string[];
  nodes: { target: string; html: string; summary: string }[];
};
const found: Row[] = [];

test.skip(!on, "set SITES_REVAMP_A11Y=1 (needs the sites dev server)");

for (const p of pages)
  for (const locale of locales)
    for (const scheme of schemes)
      for (const size of sizes) {
        const key = `${p.name} ${locale} ${scheme} ${size.name}`;
        test(`axe: ${key}`, async ({ browser }) => {
          const context = await browser.newContext({
            viewport: { width: size.width, height: size.height },
            colorScheme: scheme,
          });
          const page = await context.newPage();
          const isWidget = "referer" in p;
          // A widget frame answers only a request that says it is an iframe (Sec-Fetch-Dest) from an
          // allowed parent (Referer: http://localhost:<port>), so the widget is shown the way a host
          // page shows it: a tiny host page on localhost:3175 holding the frame.
          if (isWidget) {
            // `next dev` sends frame-ancestors 'none' + X-Frame-Options on every path (the Worker entry
            // opens it for an allowed parent, scripts/embed-host.mjs says so); drop both for this
            // harness only so the frame can load under the dev server. The markup is untouched.
            await page.route(/~embed\//, async (route) => {
              const res = await route.fetch();
              const headers = { ...res.headers() };
              delete headers["x-frame-options"];
              const csp = headers["content-security-policy"];
              if (csp)
                headers["content-security-policy"] = csp.replace(
                  "frame-ancestors 'none'",
                  "frame-ancestors http://localhost:3175",
                );
              await route.fulfill({ response: res, headers });
            });
            await page.route("http://localhost:3175/", (route) =>
              route.fulfill({
                contentType: "text/html",
                headers: { "referrer-policy": "no-referrer" },
                body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Host</title></head><body style="margin:0"><iframe id="w" title="Timetable widget" referrerpolicy="strict-origin" src="${SITE}${locale === "ar" ? "/ar" : ""}${p.path}" style="border:0;width:100%;height:900px"></iframe></body></html>`,
              }),
            );
          }
          const url = isWidget
            ? "http://localhost:3175/"
            : `${SITE}${locale === "ar" ? "/ar" : ""}${p.path === "/" ? "" : p.path}`;
          const res = await page.goto(url, { waitUntil: "load" });
          if ("status" in p) expect(res?.status()).toBe(p.status);
          await page.waitForLoadState("networkidle").catch(() => {});
          const dir = locale === "ar" ? "rtl" : "ltr";
          if (isWidget) {
            await expect(page.frameLocator("#w").locator("html")).toHaveAttribute("dir", dir);
            await expect(page.frameLocator("#w").locator(".st-widget").first()).toBeVisible();
          } else {
            await expect(page.locator("html")).toHaveAttribute("dir", dir);
          }
          const builder = new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
            .exclude("nextjs-portal");
          const { violations } = await (
            isWidget ? builder.include(["#w", "html"]) : builder
          ).analyze();
          for (const v of violations)
            found.push({
              key,
              id: v.id,
              impact: v.impact,
              help: v.help,
              wcag: v.tags.filter((t) => /^wcag\d/.test(t)),
              nodes: v.nodes.slice(0, 6).map((n) => ({
                target: n.target.join(" "),
                html: n.html.slice(0, 160),
                summary: (n.failureSummary ?? "").split("\n").slice(0, 3).join(" | "),
              })),
            });
          await context.close();
        });
      }

test.afterAll(async () => {
  const out = process.env.SITES_A11Y_OUT;
  if (!out || !on) return;
  const { writeFileSync } = await import("node:fs");
  writeFileSync(out, JSON.stringify(found, null, 2));
});
