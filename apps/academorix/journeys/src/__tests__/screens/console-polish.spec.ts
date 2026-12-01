import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { ConsoleSignIn } from "../support/console-auth";
import { personas } from "../support/personas";

/*
 * ACA-514: the console UI polish screenshots (cbc6fc6270:docs/history/audits/console-ui-polish.md). For each
 * domain's main page and drawer: light + dark × English (LTR) + Arabic (RTL), 1440×900, written to
 * docs/screenshots/console/<domain>/<page>-<theme>-<lang>.png.
 *
 *   E2E_ONLY=screens pnpm --filter @academorix/journeys exec playwright test --project=screens
 *
 * The auth pages need no backend. The signed-in domains need the local API up and seeded
 * (playwright.config.ts header) and ACADEMORIX_DEMO_PASSWORD in the shell; without it they skip.
 */

const OUT = join(import.meta.dirname, "../../../docs/screenshots/console");
const STATE = ".auth/screens-owner.json";

const publicPages: Record<string, Record<string, string>> = {
  auth: { "sign-in": "/sign-in", "sign-up": "/sign-up", "forgot-password": "/forgot-password" },
};

const domains: Record<string, Record<string, string>> = {
  athletes: { list: "/people/athletes", drawer: "/people/athletes/new" },
  schedule: { calendar: "/schedule/calendar", drawer: "/schedule/calendar/new" },
  attendance: { registers: "/attendance/registers", analytics: "/attendance/analytics" },
  development: { performance: "/development/performance", drawer: "/development/awards/issue" },
  safety: { incidents: "/health/incidents", drawer: "/health/credentials/new" },
  messaging: { messages: "/communication/messages", drawer: "/communication/announcements/new" },
  money: { invoices: "/finance/invoices", drawer: "/finance/expenses/new" },
  marketing: { campaigns: "/marketing/campaigns", drawer: "/marketing/campaigns/new" },
  reports: { home: "/reports", drawer: "/reports/schedules/new" },
  settings: { general: "/settings/general", drawer: "/settings/invoicing/entities/new" },
  studio: { home: "/studio", drills: "/studio/drills" },
};

const variants = [
  { theme: "light", lang: "en" },
  { theme: "dark", lang: "en" },
  { theme: "light", lang: "ar" },
  { theme: "dark", lang: "ar" },
] as const;

type Variant = (typeof variants)[number];

async function capture(page: Page, domain: string, name: string, path: string, v: Variant) {
  await page.emulateMedia({ colorScheme: v.theme, reducedMotion: "reduce" });
  await page.addInitScript(({ theme, lang }) => {
    try {
      localStorage.setItem("academorix.console.theme", theme);
      localStorage.setItem("academorix.console.locale", lang);
      // "Necessary only", so the consent banner doesn't cover the page.
      localStorage.setItem(
        "academorix.console.consent",
        JSON.stringify({
          status: "set",
          policyVersion: 1,
          choices: { necessary: true, analytics: false, replay: false, advertising: false },
          updatedAt: new Date().toISOString(),
        }),
      );
    } catch {
      /* storage blocked: the shot shows the defaults */
    }
  }, v);
  // A screenshot run never saves the language or theme it picked to the shared demo account.
  await page.route("**/settings/values", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.fallback(),
  );
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("dir", v.lang === "ar" ? "rtl" : "ltr");
  await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  mkdirSync(join(OUT, domain), { recursive: true });
  await page.screenshot({ path: join(OUT, domain, `${name}-${v.theme}-${v.lang}.png`) });
}

test.describe.configure({ mode: "parallel" });

for (const [domain, pages] of Object.entries(publicPages))
  for (const [name, path] of Object.entries(pages))
    for (const v of variants)
      test(`${domain} ${name} ${v.theme} ${v.lang}`, async ({ page }) => {
        // Signed out without a backend: an unreachable API reads as "maybe signed in" (session-check.ts).
        await page.route("**/auth/get-session*", (route) => route.fulfill({ json: null }));
        await capture(page, domain, name, path, v);
      });

test.describe("signed in", () => {
  test.skip(!process.env.ACADEMORIX_DEMO_PASSWORD, "needs the seeded local API (see header)");
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await new ConsoleSignIn(page).signIn(personas.owner.email);
    await context.storageState({ path: STATE });
    await context.close();
  });

  for (const [domain, pages] of Object.entries(domains))
    for (const [name, path] of Object.entries(pages))
      for (const v of variants)
        test(`${domain} ${name} ${v.theme} ${v.lang}`, async ({ browser, baseURL }) => {
          const context = await browser.newContext({
            baseURL,
            storageState: STATE,
            viewport: { width: 1440, height: 900 },
          });
          await capture(await context.newPage(), domain, name, path, v);
          await context.close();
        });
});
