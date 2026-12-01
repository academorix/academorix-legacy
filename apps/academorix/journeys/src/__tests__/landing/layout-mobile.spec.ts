import { expect, test, type Page } from "@playwright/test";

import {
  REPORT_ONLY_KINDS,
  scanEnd,
  scanPopovers,
  scanSections,
  scanTop,
  scanViewport,
  type LayoutFinding,
} from "../support/layout";

/*
 * The landing on a phone, every page from top to bottom (ACA-2367, owner 25 Nov: "lots of overlapping
 * bottom and top; full Playwright on the landing in mobile view, all pages, sections and elements").
 *
 * Phones: a small Android (360 x 740), an iPhone (390 x 844) and a large iPhone (430 x 932), light and
 * dark, English and Arabic (right to left). Each page is scrolled from top to bottom; at every screen
 * the scan (apps/academorix/journeys/src/__tests__/support/layout.ts) looks for a page wider than the screen, controls of the
 * header, the product bar or the sticky action bar drawn over each other, words cut by the screen edge,
 * text over text, the first heading under a bar, the footer's end under the sticky bar, and sections
 * that never appear. On each language's home page the phone menu and the footer's language and
 * currency pickers are opened and must fit on the screen.
 *
 * REPORT FIRST, like the touch-target and axe scans: one line per finding, attached to the test, and
 * the run fails only with LANDING_LAYOUT_ENFORCE=1.
 *
 *   default                  the smoke set below, iPhone, dark, English and Arabic (every landing-mobile run)
 *   LANDING_LAYOUT=1         every page in the sitemap, every phone, both themes, both languages
 *   LANDING_LAYOUT_PAGES     a comma list of paths instead of the sitemap ("/oversight,/pricing")
 *   LANDING_LAYOUT_MAX       at most this many pages per language (a quick pass)
 *   LANDING_LAYOUT_SHOTS=1   also compare a screenshot of every section with its baseline (first run:
 *                            add --update-snapshots and commit the baselines from the CI machine)
 *
 * Runs in the `landing-mobile` project only. Full run:
 *   LANDING_LAYOUT=1 pnpm --filter @academorix/journeys e2e:landing:layout
 */

const FULL = process.env.LANDING_LAYOUT === "1";
const ENFORCE = process.env.LANDING_LAYOUT_ENFORCE === "1";
const SHOTS = process.env.LANDING_LAYOUT_SHOTS === "1";
const MAX = Number(process.env.LANDING_LAYOUT_MAX) || Infinity;
const LISTED = (process.env.LANDING_LAYOUT_PAGES ?? "")
  .split(",")
  .map((p) => p.trim())
  .filter(Boolean);

const PHONES = [
  { name: "small-android", width: 360, height: 740 },
  { name: "iphone", width: 390, height: 844 },
  { name: "large-iphone", width: 430, height: 932 },
] as const;
const THEMES = ["light", "dark"] as const;
const LANGS = ["en", "ar"] as const;
type Lang = (typeof LANGS)[number];

/** The pages the owner named and the busiest layouts: the smoke set of every landing-mobile run. */
const SMOKE = ["/", "/oversight", "/pricing", "/product/payments", "/demo"] as const;

/** The fixed and sticky bars whose controls must never be drawn over each other. */
const BARS = [".ld-header", "[data-pbar]", ".ld-sticky[data-show]"];

/** The other thirteen languages' first path segment: a path starting with one is not English. */
const OTHER_LOCALES = [
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-hans",
  "fr",
  "es",
  "pt-br",
  "de",
  "tr",
];

const CONSENT = /^(Only what is needed|Necessary only|ما يلزم فقط|الضروري فقط)$/;

const localised = (path: string, lang: Lang) =>
  lang === "en" ? path : path === "/" ? "/ar" : `/ar${path}`;

/** Every page of one language from the landing's own sitemap (English paths, or the /ar ones). */
async function sitemapPages(page: Page, lang: Lang): Promise<string[]> {
  const res = await page.request.get("/sitemap.xml");
  expect(res.ok(), "the landing serves /sitemap.xml").toBe(true);
  const xml = await res.text();
  const paths = new Set<string>();
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const path = new URL(m[1]!.trim()).pathname.replace(/(.)\/+$/, "$1");
    const first = path.split("/")[1] ?? "";
    if (lang === "ar" ? first === "ar" : !OTHER_LOCALES.includes(first)) paths.add(path);
  }
  return [...paths].sort();
}

async function pagesFor(page: Page, lang: Lang): Promise<string[]> {
  const list = LISTED.length
    ? LISTED.map((p) => localised(p, lang))
    : FULL
      ? await sitemapPages(page, lang)
      : SMOKE.map((p) => localised(p, lang));
  return list.slice(0, MAX);
}

async function open(page: Page, path: string) {
  const res = await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const consent = page.locator("[data-consent-banner]").getByRole("button", { name: CONSENT });
  if (await consent.isVisible().catch(() => false)) await consent.click();
  return res?.status() ?? 0;
}

/** Scroll from top to bottom a screen at a time, scanning each screen; then the top, end and sections. */
async function scanPage(page: Page, path: string): Promise<LayoutFinding[]> {
  const found: LayoutFinding[] = [];
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(200);
  found.push(...(await page.evaluate(scanTop)));

  const step = Math.round((page.viewportSize()?.height ?? 800) * 0.8);
  for (let y = 0, guard = 0; guard < 200; y += step, guard++) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    // entrance motion and the headroom header's slide settle (--motion-sweep is 420 ms)
    await page.waitForTimeout(450);
    found.push(...(await page.evaluate(scanViewport, BARS)));
    const atEnd = await page.evaluate(
      () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2,
    );
    if (atEnd) break;
  }
  found.push(...(await page.evaluate(scanEnd)));
  found.push(...(await page.evaluate(scanSections)));

  if (SHOTS) {
    const sections = page.locator("#main section:not(#main section section)");
    const n = await sections.count();
    const slug = path.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "home";
    for (let i = 0; i < n; i++) {
      const s = sections.nth(i);
      if (!(await s.isVisible())) continue;
      await s.scrollIntoViewIfNeeded();
      await page.waitForTimeout(450);
      await expect
        .soft(s, `${path}: section ${i + 1} looks as its baseline`)
        .toHaveScreenshot(`${slug}-${i + 1}.png`, {
          animations: "disabled",
          maxDiffPixelRatio: 0.01,
        });
    }
  }
  return found;
}

/** The phone menu and the footer's pickers, opened on the language's home page. */
async function scanMenus(page: Page, lang: Lang): Promise<LayoutFinding[]> {
  const found: LayoutFinding[] = [];
  await open(page, localised("/", lang));

  const menu = page.locator("[data-shell-menu]").first();
  if (await menu.isVisible().catch(() => false)) {
    await menu.click();
    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(450);
    found.push(...(await page.evaluate(scanPopovers, "the phone menu")));
    found.push(...(await page.evaluate(scanViewport, ['[role="dialog"]'])));
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }

  const pickers = page.locator(
    ".lk-foot-prefs button[aria-haspopup], .lk-foot-prefs [aria-haspopup] button",
  );
  const count = await pickers.count();
  for (let i = 0; i < count; i++) {
    const picker = pickers.nth(i);
    if (!(await picker.isVisible().catch(() => false))) continue;
    await picker.scrollIntoViewIfNeeded();
    const name = (await picker.getAttribute("aria-label")) ?? (await picker.innerText()).trim();
    await picker.click();
    await page.waitForTimeout(450);
    found.push(...(await page.evaluate(scanPopovers, `the footer picker "${name}"`)));
    found.push(
      ...(await page.evaluate(scanViewport, BARS)).filter((f) => f.kind === "sideways-scroll"),
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
  }
  return found;
}

/** One console line per finding (the touch-target scan's format), duplicates from screen to screen dropped. */
function report(label: string, path: string, found: LayoutFinding[]) {
  const unique = [...new Map(found.map((f) => [`${f.kind}|${f.detail}`, f])).values()];
  for (const f of unique) console.log(`layout | ${label} | ${path} | ${f.kind} | ${f.detail}`);
  return unique;
}

const phones = FULL ? PHONES : PHONES.filter((p) => p.name === "iphone");
const themes = FULL ? THEMES : (["dark"] as const);

for (const phone of phones) {
  for (const theme of themes) {
    for (const lang of LANGS) {
      const label = `${phone.name} ${phone.width}x${phone.height}, ${theme}, ${lang}`;
      test.describe(`landing layout on a phone: ${label}`, () => {
        // Chromium only (isMobile is not offered by Firefox), decided before a browser context opens.
        test.skip(({ browserName }) => browserName !== "chromium", "measured in Chromium");
        test.use({
          viewport: { width: phone.width, height: phone.height },
          hasTouch: true,
          isMobile: true,
        });

        test.beforeEach(async ({ page }, testInfo) => {
          test.skip(testInfo.project.name !== "landing-mobile", "measured at phone widths only");
          await page.addInitScript((t) => {
            try {
              localStorage.setItem("theme", t);
            } catch {}
          }, theme);
        });

        test("every page, top to bottom", async ({ page }, testInfo) => {
          const paths = await pagesFor(page, lang);
          test.setTimeout(60_000 + paths.length * 45_000);
          const all: { path: string; findings: LayoutFinding[] }[] = [];
          for (const path of paths) {
            await test.step(path, async () => {
              const status = await open(page, path);
              expect.soft(status, `${path} answers`).toBeLessThan(400);
              const findings = report(label, path, await scanPage(page, path));
              all.push({ path, findings });
            });
          }
          const total = all.reduce((n, p) => n + p.findings.length, 0);
          await testInfo.attach("layout", {
            body: JSON.stringify({ phone, theme, lang, pages: all }, null, 2),
            contentType: "application/json",
          });
          testInfo.annotations.push({
            type: "layout",
            description: `${total} finding(s) on ${paths.length} page(s)`,
          });
          if (ENFORCE)
            for (const p of all)
              expect
                .soft(
                  p.findings.filter((f) => !REPORT_ONLY_KINDS.includes(f.kind)),
                  `${p.path} (${label}) lays out cleanly`,
                )
                .toEqual([]);
        });

        test("the phone menu and the footer pickers", async ({ page }, testInfo) => {
          const findings = report(label, "menus", await scanMenus(page, lang));
          await testInfo.attach("layout-menus", {
            body: JSON.stringify({ phone, theme, lang, findings }, null, 2),
            contentType: "application/json",
          });
          if (findings.length)
            testInfo.annotations.push({
              type: "layout",
              description: `${findings.length} finding(s)`,
            });
          if (ENFORCE)
            expect(findings.filter((f) => !REPORT_ONLY_KINDS.includes(f.kind))).toEqual([]);
        });
      });
    }
  }
}
