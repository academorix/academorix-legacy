import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { openConsole } from "../support/live/ui";
import { smokeEnv, statePath } from "./support/env";

/*
 * Row 3.18a (ACA-785, first slice ACA-488): a staging smoke per module, run before that module's
 * flag goes on for an academy in production. Read-only, as the smoke owner. For each module:
 *
 *   1. its console page opens: not the "module off" page, and either its title or, for a module
 *      whose workspace this owner may not read by design, the "no access" page;
 *   2. every API read the page makes while it loads answers: no 5xx and no failed request
 *      (`SMOKE_API_URL`), and the page settles (no API read left hanging).
 *
 * Paths follow `apps/academorix/console/src/functions/modules.function.ts`. Every key in `MODULE_FLAGS`
 * (`packages/academorix/api/src/core/flags.ts`) is either smoked here or listed in `NO_PAGE` with the
 * reason, and the first test fails when a new module is added without one.
 *
 * Before a flag goes on (apps/academorix/help/src/internal/standards/release-smoke-checklist.md, "Before a module flag goes
 * on"): `SMOKE_MODULES=bookings,payroll pnpm --filter @academorix/journeys smoke:modules`. A module
 * that is off on staging by default (`staging: false`: globalIds, wearables) runs only when named
 * there, after an operator has turned it on for the smoke academy.
 */

type Expect = "page" | "page-or-restricted";

interface ModuleSmoke {
  path: string;
  expect?: Expect;
  /** Off on staging by default (`staging: false`): smoked only when named in `SMOKE_MODULES`. */
  onlyWhenNamed?: true;
  /** Why the owner may land on "no access" (only with `expect: "page-or-restricted"`). */
  why?: string;
}

const MODULES: Record<string, ModuleSmoke> = {
  // academy
  structure: { path: "/academy/organizations" },
  regions: { path: "/academy/regions" },
  seasons: { path: "/academy/seasons" },
  sports: { path: "/settings/sports" },
  facilities: { path: "/academy/facilities" },
  bookings: { path: "/schedule/facility-bookings" },
  // people
  athletes: { path: "/people/athletes" },
  families: { path: "/people/guardians" },
  staff: { path: "/people/staff" },
  coaches: { path: "/people/coaches" },
  globalIds: { path: "/people/global-id", onlyWhenNamed: true },
  documents: { path: "/people/documents" },
  // teams
  teams: { path: "/teams" },
  rosters: { path: "/teams/rosters" },
  trials: { path: "/teams/trials" },
  enrollment: { path: "/enrollment/leads" },
  // schedule & attendance
  schedule: { path: "/schedule/training" },
  privateSessions: { path: "/schedule/private-sessions" },
  attendance: { path: "/attendance/registers" },
  attendanceAnalytics: { path: "/attendance/analytics" },
  // development
  goals: { path: "/development/goals" },
  performance: { path: "/development/performance" },
  pathways: { path: "/development/pathways" },
  awards: { path: "/development/awards" },
  wearables: { path: "/development/team-load", onlyWhenNamed: true },
  studio: { path: "/studio" },
  competition: { path: "/competition/competitions" },
  // health & safety
  medical: { path: "/health/medical" },
  incidents: { path: "/health/incidents" },
  pickup: { path: "/health/pickup" },
  safeguarding: {
    path: "/health/safeguarding",
    expect: "page-or-restricted",
    why: "cases are the DSL rota's alone; an owner or admin gets no access (services/academorix/care/safety)",
  },
  credentials: { path: "/health/credentials" },
  consents: { path: "/health/consents" },
  accessLog: { path: "/health/access-log" },
  emergency: { path: "/health/emergency" },
  // money
  invoices: { path: "/finance/invoices" },
  payments: { path: "/commerce/orders" },
  memberships: { path: "/finance/memberships" },
  expenses: { path: "/finance/expenses" },
  payroll: { path: "/finance/payroll" },
  financeOps: { path: "/finance/overview" },
  // communication
  announcements: { path: "/communication/announcements" },
  messages: { path: "/communication/messages" },
  community: { path: "/communication/community" },
  marketing: { path: "/marketing" },
  reports: { path: "/reports" },
  frontDesk: { path: "/front-desk" },
};

/** Modules with no page of their own; each is covered by the named module's smoke or by hand. */
const NO_PAGE: Record<string, string> = {
  identityDocuments: "lives inside a person's profile (documents tab); covered by `documents`",
  raiseConcern: "a drawer from any athlete, not a page; the concern lands in `safeguarding`",
  medicalRecords:
    "a clearance drawer on one incident (`/health/incidents/:id/clearance`); smoked below on the first incident",
};

/** The keys of `MODULE_FLAGS`, read from its source (this package does not import the api). */
function moduleFlagKeys(): string[] {
  const src = readFileSync(
    new URL("../../../../../../packages/academorix/api/src/core/flags.ts", import.meta.url),
    "utf8",
  );
  const block = src.slice(
    src.indexOf("export const MODULE_FLAGS = {"),
    src.indexOf("} as const satisfies Record<string, ModuleFlag>;"),
  );
  return [...block.matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1] as string);
}

const named = new Set(
  (process.env.SMOKE_MODULES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);
const selected = (module: string, smoke?: ModuleSmoke): boolean =>
  named.size > 0 ? named.has(module) : !smoke?.onlyWhenNamed;

/**
 * Watch the API reads a page makes: 5xx answers and failed requests are recorded, and the
 * in-flight count lets the test wait until the page has settled. Streams (event source,
 * websocket) never finish, so they are not counted.
 */
function watchApi(page: Page) {
  const api = smokeEnv().SMOKE_API_URL;
  const problems: string[] = [];
  let inFlight = 0;
  const ours = (url: string, type: string) =>
    url.startsWith(api) && (type === "fetch" || type === "xhr");
  const label = (method: string, url: string) => `${method} ${new URL(url).pathname}`;
  page.on("request", (r) => {
    if (ours(r.url(), r.resourceType())) inFlight++;
  });
  page.on("requestfinished", async (r) => {
    if (!ours(r.url(), r.resourceType())) return;
    inFlight--;
    const status = (await r.response())?.status() ?? 0;
    if (status >= 500) problems.push(`${label(r.method(), r.url())} answered ${status}`);
  });
  page.on("requestfailed", (r) => {
    if (!ours(r.url(), r.resourceType())) return;
    inFlight--;
    const why = r.failure()?.errorText ?? "failed";
    // A read cancelled by the page itself (navigation, unmount) is not a backend fault.
    if (!/ERR_ABORTED|cancel/i.test(why)) problems.push(`${label(r.method(), r.url())}: ${why}`);
  });
  return {
    async settled() {
      await expect
        .poll(() => inFlight, { message: "API reads still pending", timeout: 20_000 })
        .toBeLessThanOrEqual(0);
      expect(problems, "API reads that failed while the page loaded").toEqual([]);
    },
  };
}

async function expectModulePage(page: Page, kind: Expect): Promise<void> {
  await expect(page.getByTestId("module-off"), "module is switched off here").toHaveCount(0);
  const title = page.getByRole("heading", { level: 1 }).first();
  if (kind === "page") {
    await expect(page.getByTestId("no-access"), "the smoke owner has no access").toHaveCount(0);
    await expect(title).toBeVisible();
  } else {
    await expect(title.or(page.getByTestId("no-access")).first()).toBeVisible();
  }
}

test("every module flag has a smoke or a reason it has none", () => {
  const keys = moduleFlagKeys();
  expect(keys.length, "MODULE_FLAGS keys read from flags.ts").toBeGreaterThan(0);
  const missing = keys.filter((k) => !(k in MODULES) && !(k in NO_PAGE));
  expect(missing, "add these to MODULES or NO_PAGE in this file").toEqual([]);
  const unknown = [...Object.keys(MODULES), ...Object.keys(NO_PAGE)].filter(
    (k) => !keys.includes(k),
  );
  expect(unknown, "not a module flag any more").toEqual([]);
  const typo = [...named].filter((k) => !keys.includes(k));
  expect(typo, "SMOKE_MODULES names an unknown module").toEqual([]);
});

test.describe("modules, smoke owner", () => {
  test.use({ storageState: statePath("user"), viewport: { width: 1440, height: 900 } });

  for (const [module, smoke] of Object.entries(MODULES)) {
    if (!selected(module, smoke)) continue;
    test(`${module} opens and its reads answer (${smoke.path})`, async ({ page }) => {
      if (smoke.why) test.info().annotations.push({ type: "restricted", description: smoke.why });
      const api = watchApi(page);
      await openConsole(page, smoke.path);
      await expectModulePage(page, smoke.expect ?? "page");
      await api.settled();
    });
  }

  if (selected("medicalRecords"))
    test("medicalRecords: the clearance drawer opens on an incident", async ({ page }) => {
      test.info().annotations.push({
        type: "restricted",
        description: "clearances are written by medical staff; an owner may get no access",
      });
      const api = watchApi(page);
      const given = process.env.SMOKE_INCIDENT_ID?.trim();
      let incident = given ? `/health/incidents/${encodeURIComponent(given)}` : null;
      if (!incident) {
        await openConsole(page, "/health/incidents");
        await expectModulePage(page, "page");
        const firstRow = page.getByRole("row").nth(1);
        test.skip(
          (await page.getByRole("row").count()) < 2,
          "no incident in the smoke academy: record one, or set SMOKE_INCIDENT_ID",
        );
        await firstRow.click();
        await page.waitForURL(/\/health\/incidents\/[^/]+$/);
        incident = new URL(page.url()).pathname;
      }
      await openConsole(page, `${incident}/clearance`);
      await expectModulePage(page, "page-or-restricted");
      await api.settled();
    });
});
