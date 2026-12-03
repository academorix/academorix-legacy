#!/usr/bin/env node
/*
 * The console's one access map (CONSOLE_AREAS in @academorix/iam): what each persona sees in
 * the nav, the settings menu and ⌘K, and which routes open (typed links go through RouteGate).
 * Permissions only — module flags (lib/modules.ts) hide more per environment.
 *
 * The table below is the reviewed snapshot. After an intended change, regenerate it:
 *   UPDATE_ACCESS_MAP=1 node --test scripts/__tests__/access-map.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));
const PERSONAS = [
  ["owner", "owner"],
  ["admin", "admin"],
  ["front desk", "front_desk"],
  ["coach", "coach"],
  ["medical", "medical"],
  ["finance", "finance"],
];

let server;
let rows;
before(async () => {
  // Vite loads the TypeScript sources (and the workspace packages) as the app does.
  server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    resolve: { alias: { "@": `${root}src` } },
    optimizeDeps: { noDiscovery: true, include: [] },
    // Structure Wave D: workspace packages resolve to src/ through the `academorix-source` condition.
    ssr: {
      noExternal: ["@gravity-ui/icons"],
      resolve: { conditions: ["academorix-source", "node", "development|production"] },
    },
  });
  const { consoleRoleCanOpen } = await server.ssrLoadModule("@academorix/iam");
  const { NAV_ITEMS } = await server.ssrLoadModule("/src/components/dashboard/nav.ts");
  const { SETTINGS_ITEMS } = await server.ssrLoadModule(
    "/src/components/dashboard/settings/registry.ts",
  );
  const router = readFileSync(new URL("../../src/app/router.tsx", import.meta.url), "utf8");
  const routes = [...router.matchAll(/\n {10}\{ path: "([^"]+)"|\n {10}\{\n {12}path: "([^"]+)"/g)]
    .map((m) => `/${m[1] ?? m[2]}`)
    .filter((p) => !p.includes("*") && !p.includes(":"))
    // Support access and the operator console aren't role areas (RouteGate passes them).
    .filter((p) => p !== "/help/support-access" && p !== "/operator");

  const seen = new Set();
  rows = [];
  const add = (kind, name, href) => {
    const path = href.split(/[?#]/)[0] || "/";
    const key = `${kind} ${path}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      kind,
      name,
      path,
      open: PERSONAS.map(([, role]) => consoleRoleCanOpen(role, path)),
    });
  };
  for (const i of NAV_ITEMS) add("nav", i.id, i.href);
  // The settings menu gates each item by its target (`settingsHref`): moved items point elsewhere.
  for (const i of SETTINGS_ITEMS) add("settings", i.id, i.href ?? `/settings/${i.id}`);
  const navPaths = new Set(rows.map((r) => r.path));
  for (const p of routes) if (!navPaths.has(p)) add("route", p.slice(1), p);
});
after(() => server?.close());

function table() {
  const head = ["kind", "item", "path", ...PERSONAS.map(([label]) => label)];
  const body = rows.map((r) => [r.kind, r.name, r.path, ...r.open.map((o) => (o ? "✓" : "·"))]);
  const width = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const line = (cells) => `| ${cells.map((c, i) => c.padEnd(width[i])).join(" | ")} |`;
  return [line(head), line(width.map((w) => "-".repeat(w))), ...body.map(line)].join("\n");
}

test("the access map matches the reviewed persona table", () => {
  const actual = table();
  const self = fileURLToPath(import.meta.url);
  const src = readFileSync(self, "utf8");
  const start = src.lastIndexOf("/* ACCESS TABLE\n") + "/* ACCESS TABLE\n".length;
  const end = src.lastIndexOf("\nACCESS TABLE */");
  const expected = src.slice(start, end);
  if (process.env.UPDATE_ACCESS_MAP) {
    writeFileSync(self, src.slice(0, start) + actual + src.slice(end));
    return;
  }
  assert.equal(actual, expected, `the access map changed:\n${actual}`);
});

test("front desk sees no Payments or Invoicing settings; of finance only the invoice list (to take a payment)", () => {
  const fd = PERSONAS.findIndex(([, r]) => r === "front_desk");
  const open = (path) => rows.find((r) => r.path === path)?.open[fd];
  for (const p of [
    "/settings/payments",
    "/settings/invoicing",
    "/settings/languages",
    "/finance/payments",
  ])
    assert.equal(open(p), false, p);
  for (const p of ["/front-desk", "/people/athletes", "/settings/general", "/finance/invoices"])
    assert.equal(open(p), true, p);
});

test("the owner opens every row; the admin all but plan and billing", () => {
  for (const r of rows) {
    const billing = r.path === "/settings/plan" || r.path === "/settings/billing";
    assert.deepEqual([r.open[0], r.open[1]], [true, !billing], r.path);
  }
});

/* ACCESS TABLE
| kind     | item                          | path                                   | owner | admin | front desk | coach | medical | finance |
| -------- | ----------------------------- | -------------------------------------- | ----- | ----- | ---------- | ----- | ------- | ------- |
| nav      | overview                      | /                                      | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | structure                     | /academy/organizations                 | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | regions                       | /academy/regions                       | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | seasons                       | /academy/seasons                       | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | sports                        | /settings/sports                       | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | facilities                    | /academy/facilities                    | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | onboarding-funnel             | /reports/onboarding                    | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | athletes                      | /people/athletes                       | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | families                      | /people/guardians                      | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | staff                         | /people/staff                          | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | coaches                       | /people/coaches                        | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | staff-transfers               | /people/staff-transfers                | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | global-ids                    | /people/global-id                      | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | documents                     | /people/documents                      | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | teams                         | /teams                                 | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | rosters                       | /teams/rosters                         | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | trials                        | /teams/trials                          | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | registrations                 | /enrollment/registrations              | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | waitlist                      | /enrollment/waitlist                   | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | offers                        | /enrollment/offers                     | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | leads                         | /enrollment/leads                      | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | calendar                      | /schedule/calendar                     | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | venue                         | /venue                                 | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | vision                        | /vision                                | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | training                      | /schedule/training                     | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | matches                       | /schedule/matches                      | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | private-sessions              | /schedule/private-sessions             | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | bookings                      | /schedule/facility-bookings            | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| nav      | facility-hires                | /schedule/facility-hires               | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| nav      | registers                     | /attendance/registers                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | check-in                      | /attendance/check-in                   | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | attendance-analytics          | /attendance/analytics                  | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| nav      | studio                        | /studio                                | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | studio-season                 | /studio/season                         | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | drills                        | /studio/drills                         | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | curricula                     | /studio/curricula                      | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | development-overview          | /development/overview                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | progress                      | /development/progress                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | assessments                   | /development/assessments               | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | coach-notes                   | /development/notes                     | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | performance                   | /development/performance               | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | team-load                     | /development/team-load                 | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | footbar-suggestions           | /development/suggestions               | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | pathways                      | /development/pathways                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | goals                         | /development/goals                     | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | gradings                      | /development/gradings                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | awards                        | /development/awards                    | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | medical                       | /health/medical                        | ✓     | ✓     | ·          | ·     | ✓       | ·       |
| nav      | injuries                      | /health/incidents                      | ✓     | ✓     | ·          | ·     | ✓       | ·       |
| nav      | incidents                     | /health/safeguarding                   | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | background-checks             | /health/credentials                    | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | consents                      | /health/consents                       | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | access-log                    | /health/access-log                     | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | emergency                     | /health/emergency                      | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | safety-settings               | /health/pickup                         | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | competitions                  | /competition/competitions              | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | fixtures                      | /competition/fixtures                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | standings                     | /competition/standings                 | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | ladders                       | /competition/ladders                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | competition-history           | /competition/history                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | finance-overview              | /finance/overview                      | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | invoices                      | /finance/invoices                      | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | payments                      | /finance/payments                      | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | payouts                       | /finance/payouts                       | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | memberships                   | /finance/memberships                   | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | plans                         | /finance/memberships/plans             | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | pricing                       | /finance/pricing                       | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | booking-policies              | /finance/booking-policies              | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | entitlements                  | /finance/entitlements                  | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | exceptions                    | /finance/exceptions                    | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | expenses                      | /finance/expenses                      | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | payroll                       | /finance/payroll                       | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | orders                        | /commerce/orders                       | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | shop                          | /commerce/orders/shop                  | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | commerce-refunds              | /commerce/refunds                      | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | returns                       | /commerce/returns                      | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | disputes                      | /commerce/disputes                     | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | cases                         | /commerce/cases                        | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | wallets                       | /commerce/wallets                      | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | discounts                     | /commerce/discounts                    | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | payment-plans                 | /commerce/payment-plans                | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | schools                       | /finance/schools                       | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | reception                     | /front-desk                            | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | visitors                      | /front-desk/visitors                   | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| nav      | approvals                     | /front-desk/approvals                  | ✓     | ✓     | ✓          | ·     | ·       | ✓       |
| nav      | announcements                 | /communication/announcements           | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | messages                      | /communication/messages                | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | community                     | /communication/community               | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| nav      | media-library                 | /communication/media                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | templates                     | /settings/notifications                | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | notification-templates        | /communication/notifications/templates | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | delivery-log                  | /communication/notifications/log       | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | workforce-overview            | /workforce                             | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | workforce-rota                | /workforce/rota                        | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | workforce-open-shifts         | /workforce/open-shifts                 | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | workforce-shift-templates     | /workforce/shift-templates             | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | workforce-tasks               | /workforce/tasks                       | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | workforce-checklists          | /workforce/checklists                  | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | workforce-templates           | /workforce/templates                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-overview            | /marketing                             | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-campaigns           | /marketing/campaigns                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-automations         | /marketing/automations                 | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-audiences           | /marketing/audiences                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-templates           | /marketing/templates                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | showcase                      | /marketing/showcase                    | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | showcase-renders              | /marketing/showcase/renders            | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-reports             | /marketing/reports                     | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-referrals           | /marketing/referrals                   | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-consent             | /marketing/consent                     | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-short-links         | /marketing/short-links                 | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-in-app              | /marketing/in-app                      | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | marketing-settings            | /marketing/settings                    | ✓     | ✓     | ·          | ·     | ·       | ·       |
| nav      | reports                       | /reports                               | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| nav      | settings                      | /settings                              | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | organization                  | /settings/organization                 | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | organization-billing          | /settings/organization/billing         | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | organization-map              | /settings/organization/map             | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | profile                       | /settings/profile                      | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | branding                      | /settings/branding                     | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | email-branding                | /settings/branding/email               | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | users                         | /settings/users                        | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | structure                     | /settings/structure                    | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | forms                         | /settings/forms                        | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | plan                          | /settings/plan                         | ✓     | ·     | ·          | ·     | ·       | ·       |
| settings | requirements                  | /settings/requirements                 | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | domains                       | /settings/domains                      | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | security                      | /settings/security                     | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | sales-billing                 | /settings/sales-billing                | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | audit                         | /settings/audit                        | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | privacy                       | /settings/privacy                      | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | member-defaults               | /settings/member-defaults              | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | integrations                  | /settings/integrations                 | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | modules                       | /settings/modules                      | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | ai                            | /settings/ai                           | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | appearance                    | /settings/appearance                   | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | general                       | /settings/general                      | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | sports                        | /settings/sports                       | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | seasons                       | /settings/seasons                      | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | payments                      | /settings/payments                     | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | wallets                       | /settings/wallets                      | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | referrals                     | /settings/referrals                    | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | invoicing                     | /settings/invoicing                    | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| settings | memberships                   | /finance/memberships/plans             | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| settings | pricing                       | /finance/pricing                       | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| settings | booking-policies              | /finance/booking-policies              | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| settings | notifications                 | /settings/notifications                | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | safeguarding                  | /health/pickup                         | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | documents                     | /settings/documents                    | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | locations                     | /settings/locations                    | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | calendar                      | /settings/calendar                     | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| settings | languages                     | /settings/languages                    | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | website                       | /settings/website                      | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | website-widgets               | /website/widgets                       | ✓     | ✓     | ·          | ·     | ·       | ·       |
| settings | policies                      | /settings/policies                     | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | onboarding/personal           | /onboarding/personal                   | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| route    | onboarding/academy            | /onboarding/academy                    | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| route    | front-desk/kiosk              | /front-desk/kiosk                      | ✓     | ✓     | ✓          | ·     | ·       | ·       |
| route    | setup/go-live                 | /setup/go-live                         | ✓     | ✓     | ✓          | ·     | ✓       | ✓       |
| route    | development/skills            | /development/skills                    | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | competition/video/highlights  | /competition/video/highlights          | ✓     | ✓     | ·          | ✓     | ·       | ·       |
| route    | competition/match-live        | /competition/match-live                | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | competition/match-reports     | /competition/match-reports             | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | community/story-drafts        | /community/story-drafts                | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | vision/cameras                | /vision/cameras                        | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | teams/website                 | /teams/website                         | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | finance/memberships/fee-plans | /finance/memberships/fee-plans         | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| route    | reports/term-review           | /reports/term-review                   | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| route    | reports/finance               | /reports/finance                       | ✓     | ✓     | ·          | ·     | ·       | ✓       |
| route    | marketing/campaigns/new       | /marketing/campaigns/new               | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | marketing/in-app/new          | /marketing/in-app/new                  | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | me                            | /me                                    | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | me/security                   | /me/security                           | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | apps                          | /apps                                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | apps/streaming                | /apps/streaming                        | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | search                        | /search                                | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | me/safeguarding-lead          | /me/safeguarding-lead                  | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | me/notifications              | /me/notifications                      | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | studio/formations             | /studio/formations                     | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | studio/event-map              | /studio/event-map                      | ✓     | ✓     | ✓          | ✓     | ✓       | ✓       |
| route    | website                       | /website                               | ✓     | ✓     | ·          | ·     | ·       | ·       |
| route    | website/hub                   | /website/hub                           | ✓     | ✓     | ·          | ·     | ·       | ·       |
ACCESS TABLE */
