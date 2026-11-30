import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { test, expect, type Page } from "@playwright/test";

import { evidence, operator } from "../support/sites-revamp/backend";
import { canDevSignIn } from "../support/sites-revamp/console";

/*
 * Backend-control matrix, part 3 (Part C): the Ops app (apps/academorix/ops, port 3300) screens that
 * control the websites. The local operator signs in with the password-less POST /dev/sign-in
 * (secondFactor); the page's own `/api/*` calls carry that bearer through a route handler, so no
 * token is ever printed, stored or written. Per screen: opened in a browser, a screenshot, no raw
 * message keys on the page, no console errors, in English and Arabic.
 *
 *   E2E_OPS_URL           the Ops dev server     default http://localhost:3300
 *   E2E_MATRIX_SHOTS      where the screenshots go
 *
 * API-level setup, one browser: --no-deps, --workers=1 (heavy.sh).
 */

const OPS = (process.env.E2E_OPS_URL ?? "http://localhost:3300").replace(/\/+$/, "");
const SHOTS =
  process.env.E2E_MATRIX_SHOTS ?? join(process.cwd(), "test-results", "sites-revamp-matrix", "ops");

/** Every website-related Ops screen (the rail's Website section, plus the places that show domains, add-ons, marks and health). */
const SCREENS = [
  { id: "words", path: "/website/words", heading: /Website words/ },
  { id: "words-languages", path: "/website/words?languages=1", heading: /Languages of the words/ },
  { id: "templates", path: "/website/templates", heading: /Starter templates/ },
  { id: "policies", path: "/website/policies", heading: /Policy templates/ },
  { id: "tenants", path: "/tenants", heading: /Academies/ },
  { id: "prices", path: "/prices", heading: /Price books/ },
  { id: "health", path: "/health", heading: /Health/ },
] as const;

/** A message key that reached the page: `ops.words.title`, `console.website.x`, `content.sessions.few`. */
const RAW_KEY =
  /\b(?:ops|console|site|content|live|auth|common|nav|frame|home)\.[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+\b/;

async function openOps(page: Page, token: string, locale: "en" | "ar") {
  // The bearer rides on the page's own API calls; the page itself never holds it.
  await page.route(/\/api\//, (route) =>
    route.continue({ headers: { ...route.request().headers(), authorization: `Bearer ${token}` } }),
  );
  await page.addInitScript((l) => {
    try {
      localStorage.setItem("academorix.ops.locale", l);
      localStorage.setItem("academorix.console.locale", l);
    } catch {
      /* private window */
    }
  }, locale);
}

test.describe.configure({ mode: "serial" });
test.describe("backend control: the Ops screens", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.setTimeout(240_000);

  let token = "";
  test.beforeAll(async () => {
    token = (await operator()).token;
    mkdirSync(SHOTS, { recursive: true });
  });

  for (const locale of ["en", "ar"] as const) {
    for (const s of SCREENS) {
      test(`C-${s.id}-${locale}: opens, no raw keys, no console errors, screenshot`, async ({
        page,
      }) => {
        const errors: string[] = [];
        page.on("console", (m) => {
          if (m.type() === "error") errors.push(m.text().slice(0, 200));
        });
        page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
        await openOps(page, token, locale);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(OPS + s.path, { waitUntil: "domcontentloaded" });
        const main = page.locator("main").first();
        await expect(main).toBeVisible({ timeout: 60_000 });
        if (locale === "en")
          await expect(page.getByText(s.heading).first()).toBeVisible({ timeout: 60_000 });
        // The rows come from the backend: wait for the loading skeletons to go.
        await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
        await page.waitForTimeout(800);
        const body = await page.locator("body").innerText();
        const raw = body.match(new RegExp(RAW_KEY, "g")) ?? [];
        const dir = await page.locator("html").getAttribute("dir");
        await page.screenshot({ path: join(SHOTS, `${s.id}-${locale}.png`), fullPage: false });
        // A phrase KEY is shown on purpose in the Words list (an operator edits keys); only keys
        // outside that screen's rows count.
        const stray = s.id.startsWith("words")
          ? raw.filter((k) => !/^(live|content|common|frame|home|nav|auth|site)\./.test(k))
          : raw;
        evidence(`C-ops-${s.id}-${locale}`, {
          path: s.path,
          dir,
          rawKeys: [...new Set(stray)],
          consoleErrors: errors,
          screenshot: `ops/${s.id}-${locale}.png`,
        });
        expect([...new Set(stray)], "message keys on the page").toEqual([]);
        expect(errors, "console errors").toEqual([]);
        if (locale === "ar") expect(dir).toBe("rtl");
      });
    }
  }

  void writeFileSync;
});
