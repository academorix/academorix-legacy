import { mkdirSync, writeFileSync } from "node:fs";

import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";
import { storageStatePath, type ConsolePersona } from "../support/personas";

/*
 * Console page audit — opt-in (`E2E_AUDIT=1 pnpm --filter @academorix/e2e exec playwright
 * test console/page-audit --project=console`). Visits every route in nav.ts + router.tsx
 * (settings pages and nested drawer routes included) as the owner, as front desk and as the
 * coach (Daniel — his teams only), and classifies each one:
 *
 *   ok        a heading and content rendered
 *   blank     the main area rendered (almost) nothing
 *   error     the route error boundary or an in-page "Couldn't load this"
 *   planned   the planned-module scaffold ("Arrives in M#")
 *   no-access a calm "your role can't …" state
 *   404       "Page not found"
 *
 * Plus console errors / uncaught page errors, and horizontal overflow at 375 / 390 / 768 /
 * 1024 / 1440 (owner only). Results → tests/e2e/.cache/page-audit/<persona>.json (outside test-results, which every run clears); the table in
 * TASKS.md "Console page audit" is written from them.
 */

const AUDIT = process.env.E2E_AUDIT === "1";
const WIDTHS = (process.env.E2E_AUDIT_WIDTHS ?? "375,390,768,1024,1440").split(",").map(Number);

/** Every route: nav hrefs, router paths, settings pages, nested overlays with fixture ids. */
export const AUDIT_ROUTES: readonly string[] = [
  "/",
  // Academy
  "/academy/organizations",
  "/academy/organizations/branches/new",
  "/academy/organizations/branches/scp_downtown",
  "/academy/organizations/branches/scp_downtown/edit",
  "/academy/regions",
  "/academy/regions/new",
  "/academy/seasons",
  "/academy/seasons/new",
  "/academy/seasons/sea_current",
  "/academy/seasons/sea_current/windows/new",
  "/academy/seasons/sea_current/age-rules/new",
  "/academy/facilities",
  // People
  "/people/athletes",
  "/people/athletes/new",
  "/people/athletes/import",
  "/people/athletes/ath_adam",
  "/people/athletes/ath_adam/transfer",
  "/people/athletes?tab=card",
  "/people/athletes?tab=assessment",
  "/people/guardians",
  "/people/guardians/link",
  "/people/staff",
  "/people/coaches",
  "/people/global-id",
  "/people/documents",
  // Teams
  "/teams",
  "/teams/rosters",
  "/teams/rosters/add",
  "/teams/trials",
  "/teams/trials?view=sessions",
  "/teams/trials/invite",
  "/teams/trials/sessions/new",
  "/teams/trials/tcd_001",
  // Enrollment
  "/enrollment/registrations",
  "/enrollment/waitlist",
  "/enrollment/offers",
  "/enrollment/leads",
  "/enrollment/leads/new",
  // Schedule
  "/schedule/calendar",
  "/schedule/calendar/new",
  "/schedule/calendar?view=resources",
  "/schedule/calendar?view=map",
  "/schedule/training",
  "/schedule/matches",
  "/schedule/private-sessions",
  "/schedule/private-sessions?view=availability",
  "/schedule/private-sessions/new",
  "/schedule/private-sessions/pvb_001",
  "/schedule/facility-bookings",
  // Attendance
  "/attendance/registers",
  "/health/credentials?view=board",
  "/attendance/analytics",
  // Studio
  "/studio",
  "/studio/drills",
  // Development
  "/development/performance",
  "/development/performance/record",
  "/development/team-load",
  "/development/suggestions",
  "/development/pathways",
  "/development/pathways/prospects/new",
  "/development/pathways/notes/new",
  "/development/awards",
  "/development/awards/issue",
  "/development/awards/templates/new",
  // Health
  "/health/medical",
  "/health/incidents",
  "/health/incidents?status=clearance",
  "/health/incidents/inc_adam_ankle",
  "/health/safeguarding",
  "/health/credentials",
  "/health/credentials/new",
  "/health/consents",
  "/health/access-log",
  "/health/emergency",
  "/health/emergency/new",
  // Competition
  "/competition",
  "/competition/new",
  "/competition/fixtures",
  "/competition/standings",
  // Finance
  "/finance/invoices",
  "/commerce/orders?tab=payments",
  "/finance/memberships",
  "/finance/memberships/mem_adam",
  "/finance/expenses",
  "/finance/expenses/new",
  "/finance/expenses/recurring/new",
  "/finance/expenses/vendors/new",
  "/finance/expenses/categories/new",
  "/finance/payroll",
  "/finance/payroll/new",
  "/finance/payroll/profiles/new",
  "/finance/overview",
  // Commerce
  "/commerce/orders",
  "/commerce/orders/new",
  "/commerce/refunds",
  "/commerce/refunds/new",
  "/commerce/returns",
  "/commerce/disputes",
  "/commerce/cases",
  "/commerce/cases/new",
  "/commerce/wallets",
  "/commerce/wallets/adjust",
  "/commerce/discounts",
  "/commerce/discounts/new",
  "/commerce/payment-plans",
  "/commerce/payment-plans/new",
  // Front desk
  "/front-desk",
  "/front-desk/visitors",
  "/front-desk/visitors/new",
  "/front-desk/visitors/day-pass",
  "/front-desk/approvals",
  // Communication
  "/communication/announcements",
  "/communication/announcements/new",
  "/communication/messages",
  "/communication/notifications/log",
  // Old AI pages — now redirects that open the assistant panel
  "/ai",
  "/ai/coach",
  // Personal
  "/me",
  // Reports
  "/reports",
  "/reports/schedules/new",
  "/reports/attendance",
  // Settings
  "/settings",
  "/settings/organization",
  "/settings/organization/entities/new",
  "/settings/organization/academies/new",
  "/settings/profile",
  "/settings/general",
  "/settings/users",
  "/settings/structure",
  "/settings/sports",
  "/settings/sports/football",
  "/settings/plan",
  "/settings/billing",
  "/settings/domains",
  "/settings/security",
  "/settings/audit",
  "/settings/privacy",
  "/settings/integrations",
  "/settings/integrations/footbar",
  "/settings/seasons",
  "/settings/payments",
  "/settings/invoicing",
  "/finance/memberships/plans",
  "/settings/notifications",
  "/health/pickup",
  "/settings/documents",
  "/settings/locations",
  "/settings/calendar",
  "/settings/languages",
  "/settings/website",
  "/settings/policies",
  // Not a route
  "/definitely-not-a-page",
];

export type AuditStatus = "ok" | "blank" | "error" | "planned" | "no-access" | "404";

export interface AuditRow {
  path: string;
  status: AuditStatus;
  heading: string | null;
  consoleErrors: string[];
  /** width → scrollWidth overflow in px (0 = none) + the widest offenders. */
  overflow: Record<number, { px: number; offenders: string[] }>;
}

async function classify(page: import("@playwright/test").Page): Promise<{
  status: AuditStatus;
  heading: string | null;
}> {
  return page.evaluate(() => {
    const main = document.querySelector("main") ?? document.body;
    const text = (main.textContent ?? "").replace(/\s+/g, " ").trim();
    const all = (document.body.textContent ?? "").replace(/\s+/g, " ");
    const h1 = document.querySelector("main h1, h1")?.textContent?.trim() ?? null;
    let status: "ok" | "blank" | "error" | "planned" | "no-access" | "404" = "ok";
    if (/Page not found|Nothing lives here/.test(all)) status = "404";
    else if (/Something went wrong|This page hit an error|Couldn.t load this/.test(all))
      status = /Your role can.t/.test(all) ? "no-access" : "error";
    else if (/Your role can.t|don.t have access|No access to/.test(all)) status = "no-access";
    else if (/Arrives in M\d/.test(all)) status = "planned";
    else if (text.length < 40) status = "blank";
    return { status, heading: h1 };
  });
}

async function settle(page: import("@playwright/test").Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page
    .waitForFunction(() => !document.querySelector('[aria-busy="true"]'), undefined, {
      timeout: 5_000,
    })
    .catch(() => undefined);
  await page.waitForTimeout(300);
}

async function overflowAt(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const px = Math.max(0, document.documentElement.scrollWidth - vw);
    const offenders = px
      ? [...document.querySelectorAll<HTMLElement>("body *")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.right > vw + 1 && getComputedStyle(el).position !== "fixed";
          })
          .slice(-4)
          .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join(".")}`)
      : [];
    return { px, offenders };
  });
}

const personasToRun: ConsolePersona[] = ["owner", "frontDesk", "consoleCoach"];

for (const persona of personasToRun) {
  test.describe(`page audit (${persona})`, () => {
    test.skip(!AUDIT, "set E2E_AUDIT=1 to run the page audit");
    test.use({ persona, storageState: storageStatePath(persona) });
    test.describe.configure({ mode: "serial" });
    test.setTimeout(60 * 60_000);

    test(`every route as ${persona}`, async ({ browser }) => {
      const context = await browser.newContext({
        storageState: storageStatePath(persona),
        viewport: { width: 1440, height: 900 },
        serviceWorkers: "block",
        locale: "en-GB",
        timezoneId: "Asia/Dubai",
      });
      const page = await context.newPage();
      await pinClock(page);
      const rows: AuditRow[] = [];
      let errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text().slice(0, 200));
      });
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));

      for (const path of AUDIT_ROUTES) {
        // E2E_AUDIT_VERBOSE=1 prints each route as it is visited (find a route that hangs).
        if (process.env.E2E_AUDIT_VERBOSE === "1") console.log(`[audit ${persona}] ${path}`);
        errors = [];
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(path);
        await settle(page);
        const { status, heading } = await classify(page);
        const overflow: AuditRow["overflow"] = {};
        if (persona === "owner")
          for (const w of WIDTHS) {
            await page.setViewportSize({ width: w, height: w < 768 ? 812 : 900 });
            await page.waitForTimeout(250);
            overflow[w] = await overflowAt(page);
          }
        rows.push({ path, status, heading, consoleErrors: [...new Set(errors)], overflow });
      }
      mkdirSync(".cache/page-audit", { recursive: true });
      writeFileSync(`.cache/page-audit/${persona}.json`, JSON.stringify(rows, null, 2));
      await context.close();
      expect(rows.length).toBe(AUDIT_ROUTES.length);
      // The coach: a gated route shows the calm no-access note — never a blank page or a
      // crash. (The owner / front-desk tables are reviewed by hand in TASKS.md.)
      if (persona === "consoleCoach")
        expect(
          rows
            .filter((r) => r.status === "blank" || r.status === "error")
            .map((r) => `${r.path} → ${r.status}`),
        ).toEqual([]);
    });
  });
}
