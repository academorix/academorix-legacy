#!/usr/bin/env node
/*
 * ACA-2207: Reception opens to the head coach. The route already let `reception.checkin` through
 * (console-areas), and the server answers the board for a head coach (`deskOrHeadCoach`,
 * `canSeeSession`), but the page itself asked for `reception.use` alone and showed "no access".
 * (The roles themselves are pinned in packages/figentra/iam front-desk.test.ts.) The page and Attendance › Check-in now open for either permission; what only the desk may
 * use (walk-in search of every athlete and guardian, the station, visitors, idle sign-out,
 * credentials) stays behind `reception.use`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const reception = read("../../src/components/dashboard/front-desk/reception-view.tsx");
const checkIn = read("../../src/components/dashboard/attendance/check-in-view.tsx");
const kit = read("../../src/components/dashboard/front-desk/kit.tsx");

test("the board hook opens for the desk or check-in, and says who is the desk", () => {
  assert.ok(/export function useBoardAccess\(\)/.test(kit));
  assert.ok(
    /useDeskCan\("reception\.use"\)/.test(kit) && /useDeskCan\("reception\.checkin"\)/.test(kit),
  );
  assert.ok(/can: desk\.can \|\| checkIn\.can/.test(kit));
});

test("Reception and Check-in gate the board on the hook, not on reception.use alone", () => {
  for (const src of [reception, checkIn]) {
    assert.ok(/const allowed = useBoardAccess\(\);/.test(src));
    assert.ok(!/useDeskCan\("reception\.use"\)/.test(src));
  }
});

test("desk-only parts of the page wait for the desk", () => {
  assert.ok(/useKioskAutoSignOutMinutes\(desk\.branchId, allowed\.desk\)/.test(reception));
  assert.ok(/useDeskIdleSignOut\(idleMinutes, allowed\.desk\)/.test(reception));
  assert.ok(/allowed\.desk && !isDesktop\(\)/.test(reception));
  assert.ok(/value=\{allowed\.desk \? b\.visitorsOnSite : null\}/.test(reception));
  assert.equal(
    (reception.match(/allowed\.desk\s*\?\s*\{/g) ?? []).length,
    1,
    "search is desk-only",
  );
  assert.equal((checkIn.match(/allowed\.desk\s*\?\s*\{/g) ?? []).length, 1, "search is desk-only");
  assert.ok(/\{allowed\.desk \? \(\s*<Panel[\s\S]*<CredentialsPanel \/>/.test(checkIn));
});
