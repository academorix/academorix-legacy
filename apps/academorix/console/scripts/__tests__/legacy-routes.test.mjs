#!/usr/bin/env node
/*
 * Spec 051 task 2.1 (D1, §88): every pre-canonical console URL redirects to its canonical one,
 * through the router's real route table (paths read from src/app/router.tsx, ranked by React
 * Router's own matcher), and nothing in the nav still points at a legacy URL.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { matchRoutes } from "react-router";

import { DEEP_LINKS } from "@academorix/domain";
import { NAV_ITEMS } from "../../src/components/dashboard/nav.ts";
import { canonicalPath, LEGACY_ROUTE_PATHS } from "../../src/functions/legacy-routes.function.ts";

/** legacy URL → canonical URL. Every legacy prefix is here, bare and with a sub-path / query. */
const EXPECTED = [
  ["/settings/safeguarding", "/health/pickup"],
  ["/finance/new", "/finance/invoices/new"],
  ["/settings/memberships", "/finance/memberships/plans"],
  ["/orders", "/commerce/orders"],
  ["/refunds", "/commerce/refunds"],
  ["/returns", "/commerce/returns"],
  ["/disputes", "/commerce/disputes"],
  ["/cases", "/commerce/cases"],
  ["/wallets", "/commerce/wallets"],
  ["/discounts", "/commerce/discounts"],
  ["/payment-plans", "/commerce/payment-plans"],
  ["/announcements", "/communication/announcements"],
  ["/messages", "/communication/messages"],
  ["/notifications/log", "/communication/notifications/log"],
  ["/finance", "/finance/overview"],
  ["/finance?payer=per_1", "/finance/invoices?payer=per_1"],
  ["/structure", "/academy/organizations"],
  ["/structure/branches/new", "/academy/organizations/branches/new"],
  ["/structure/branches/scp_1/edit", "/academy/organizations/branches/scp_1/edit"],
  ["/regions", "/academy/regions"],
  ["/regions/reg_1", "/academy/regions/reg_1"],
  ["/seasons", "/academy/seasons"],
  ["/seasons/sea_1/windows/new", "/academy/seasons/sea_1/windows/new"],
  ["/facilities", "/academy/facilities"],
  ["/athletes", "/people/athletes"],
  ["/athletes?tab=card", "/people/athletes?tab=card"],
  ["/athletes/new", "/people/athletes/new"],
  ["/athletes/import", "/people/athletes/import"],
  ["/athletes/ath_1/transfer?enrollment=enr_1", "/people/athletes/ath_1/transfer?enrollment=enr_1"],
  ["/families", "/people/guardians"],
  ["/families/link?household=hh_1", "/people/guardians/link?household=hh_1"],
  ["/families/hh_1", "/people/guardians/hh_1"],
  ["/staff", "/people/staff"],
  ["/staff/invite", "/people/staff/invite"],
  ["/coaches", "/people/coaches"],
  ["/coaches/invite", "/people/coaches/invite"],
  ["/people/links", "/people/global-id"],
  ["/documents", "/people/documents"],
  ["/documents?tab=signatures", "/people/documents?tab=signatures"],
  ["/schedule", "/schedule/calendar"],
  ["/schedule/", "/schedule/calendar"],
  ["/schedule?view=resources", "/schedule/calendar?view=resources"],
  ["/schedule?view=list", "/schedule/training"],
  ["/schedule?view=list&team=tea_1", "/schedule/training?team=tea_1"],
  ["/schedule/new", "/schedule/calendar/new"],
  ["/schedule/bookings", "/schedule/facility-bookings"],
  // Coach Studio (StudioMap2: drills and curricula are Studio pages again) + Competition (task 3.5)
  ["/development/drills", "/studio/drills"],
  ["/development/curricula", "/studio/curricula"],
  ["/competition", "/competition/competitions"],
  ["/competition/", "/competition/competitions"],
  ["/competition/new", "/competition/competitions/new"],
  ["/competition/cmp_1", "/competition/competitions/cmp_1"],
];

/** Top-level console page paths (not the catch-all) as router.tsx declares them (ConsoleGate children). */
const source = readFileSync(new URL("../../src/app/router.tsx", import.meta.url), "utf8");
const PAGE_PATHS = [
  ...source.matchAll(/\n {10}\{ path: "([^"]+)"|\n {10}\{\n {12}path: "([^"]+)"/g),
]
  .map((m) => m[1] ?? m[2])
  .filter((path) => path !== "*");
const ROUTES = [
  // `/*`: a page's own overlays (new, :id, edit) are its child routes.
  ...PAGE_PATHS.map((path) => ({ path: `${path}/*`, id: `page:${path}` })),
  ...LEGACY_ROUTE_PATHS.map((path) => ({ path, id: `legacy:${path}` })),
  { path: "*", id: "catch-all" },
];
const routeFor = (url) => matchRoutes(ROUTES, url.split("?")[0])?.at(-1)?.route.id;

test("every legacy prefix is covered by an expectation", () => {
  for (const path of LEGACY_ROUTE_PATHS) {
    const bare = `/${path.replace(/\/\*$/, "")}`;
    assert.ok(
      EXPECTED.some(([legacy]) => legacy === bare),
      `no expectation for ${bare}`,
    );
  }
});

for (const [legacy, canonical] of EXPECTED)
  test(`${legacy} redirects to ${canonical}`, () => {
    assert.match(routeFor(legacy) ?? "", /^legacy:/, `${legacy} is not routed to a redirect`);
    assert.equal(canonicalPath(...splitUrl(legacy)), canonical);
    // The target is a real page, not another redirect or the catch-all.
    assert.match(routeFor(canonical) ?? "", /^page:/, `${canonical} is not a page route`);
    assert.equal(canonicalPath(...splitUrl(canonical)), null);
  });

test("canonical neighbours are not redirected", () => {
  for (const url of [
    "/schedule/matches",
    "/schedule/private-sessions",
    "/schedule/training",
    "/teams",
    "/teams/rosters",
    "/enrollment/leads",
    "/attendance/registers",
    "/settings/structure",
    "/studio",
    "/studio/boards/brd_1",
    "/studio/drills",
    "/studio/curricula",
    "/studio/season/tea_1",
    "/studio/formations",
    "/competition/fixtures",
    "/competition/fixtures/fix_1",
    "/competition/standings",
    "/competition/history",
    "/competition/ladders",
    "/competition/match-live",
    "/competition/match-reports",
    "/competition/video/highlights",
    "/competition/video/fix_1",
    "/development/progress/ath_1",
    "/development/assessments",
    "/development/assessments/ath_1",
    "/development/assessments/ath_1/asm_1",
    "/development/drills",
    "/development/curricula",
  ]) {
    assert.equal(canonicalPath(url), null, url);
    assert.doesNotMatch(routeFor(url) ?? "", /^legacy:/, url);
  }
});

test("no page the router declares reads as a legacy URL (the route gate waves legacy URLs through)", () => {
  const legacy = PAGE_PATHS.filter((path) => !LEGACY_ROUTE_PATHS.includes(path))
    .map((path) => `/${path.replace(/:([A-Za-z]+)/g, "$1_1")}`)
    .filter((url) => canonicalPath(url) !== null);
  assert.deepEqual(legacy, []);
});

test("the nav (sidebar, breadcrumbs, ⌘K) links only canonical URLs", () => {
  for (const item of NAV_ITEMS)
    assert.equal(canonicalPath(...splitUrl(item.href)), null, item.href);
});

test("/schedule/events/:id (schedule notification deep links) is a page", () => {
  assert.equal(routeFor("/schedule/events/evt_1"), "page:schedule/events/:eventId");
  assert.equal(canonicalPath("/schedule/events/evt_1"), null);
});

// The Phase 2 domains (task 2.1). Finance / health / communication deep links move with
// their own phases (tasks 3.5, 4.2, 5.2) and join this list then.
const PHASE_2 = /^\/(academy|people|teams|enrollment|schedule|attendance)(\/|$)/;

test("every Phase 2 notification deep link opens a console page, never a redirect or the catch-all", () => {
  // Any field a builder reads is a plausible id.
  const data = new Proxy(
    {},
    { get: (_, key) => (typeof key === "string" ? `${key}_1` : undefined) },
  );
  let n = 0;
  const bad = [];
  for (const [kind, build] of Object.entries(DEEP_LINKS)) {
    const target = build?.(data)?.console;
    if (!target || !PHASE_2.test(target)) continue;
    n++;
    if (!(routeFor(target) ?? "").startsWith("page:")) bad.push(`${kind} → ${target}`);
  }
  assert.ok(n >= 10, `checked ${n} deep links`);
  assert.deepEqual(bad, []);
});

function splitUrl(url) {
  const i = url.indexOf("?");
  return i < 0 ? [url, ""] : [url.slice(0, i), url.slice(i)];
}
