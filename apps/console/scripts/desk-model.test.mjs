#!/usr/bin/env node
/* The front-desk Desk (2026-10-25): who lands on it, the route guard, today's alerts. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  deskAlerts,
  deskPersona,
  deskRedirect,
  heldConsoleRoles,
  usesDeskShell,
} from "../src/components/dashboard/desk/desk-model.ts";

const KEYS = ["owner", "admin", "branch_manager", "front_desk", "finance", "medical", "coach"];
const me = (consoleRole, ...roles) => ({
  consoleRole,
  grants: roles.map((role) => ({ role, scopePath: "elite", expiresAt: null })),
});
const persona = (m) => deskPersona(heldConsoleRoles(m, KEYS));

test("persona: front desk alone is the Desk; plus another console role is mixed; else none", () => {
  assert.equal(persona(me("front_desk", "front_desk")), "desk");
  // a family grant does not open console areas
  assert.equal(persona(me("front_desk", "front_desk", "parent_guardian")), "desk");
  assert.equal(persona(me("front_desk", "front_desk", "finance")), "mixed");
  assert.equal(persona(me("branch_manager", "branch_manager", "front_desk")), "mixed");
  assert.equal(persona(me("front_desk", "front_desk", "head_coach")), "mixed");
  assert.equal(persona(me("admin", "admin")), "none");
  assert.equal(persona(null), "none");
  // an expired time-boxed grant no longer makes a desk-only person mixed
  const expired = me("front_desk", "front_desk", "finance");
  expired.grants[1].expiresAt = "2020-01-01T00:00:00Z";
  assert.equal(persona(expired), "desk");
});

test("route guard: front desk lands on /desk and stays inside the Desk's routes", () => {
  assert.equal(deskRedirect("/", "desk", false), "/desk");
  assert.equal(deskRedirect("/", "desk", true), "/desk");
  for (const p of ["/finance/invoices", "/settings/general", "/academy/organizations", "/seasons"])
    assert.equal(deskRedirect(p, "desk", false), "/desk", p);
  for (const p of [
    "/desk",
    "/front-desk/visitors/new",
    "/front-desk/approvals",
    "/attendance/check-in",
    "/people/athletes/new",
    "/commerce/orders/new",
    "/enrollment/leads",
    "/me/security",
  ])
    assert.equal(deskRedirect(p, "desk", false), null, p);
  // segment-aware: /desktop is not /desk
  assert.equal(deskRedirect("/desktop", "desk", false), "/desk");
});

test("route guard: admins are unaffected; mixed roles land on the Desk until they open the full console", () => {
  for (const p of ["/", "/finance/invoices", "/desk", "/settings/general"])
    assert.equal(deskRedirect(p, "none", false), null, p);
  assert.equal(deskRedirect("/", "mixed", false), "/desk");
  assert.equal(deskRedirect("/", "mixed", true), null);
  assert.equal(deskRedirect("/finance/invoices", "mixed", false), null);
});

test("frame: the Desk frame for /desk, and for every desk route of a desk-only person", () => {
  assert.equal(usesDeskShell("/desk", "none"), true);
  assert.equal(usesDeskShell("/front-desk/visitors", "desk"), true);
  assert.equal(usesDeskShell("/front-desk/visitors", "mixed"), false);
  assert.equal(usesDeskShell("/front-desk/visitors", "none"), false);
  assert.equal(usesDeskShell("/", "none"), false);
});

const row = (athleteId, state, pickupList = [{ name: "Mum" }]) => ({
  athleteId,
  name: athleteId.toUpperCase(),
  state,
  pickupList,
});

test("alerts: late pickups, nobody to collect, unescorted visitors, overdue — only non-zero", () => {
  const board = {
    visitorAlerts: 1,
    sessions: [
      {
        title: "U10",
        phase: "finished",
        cancelled: false,
        arrivals: [row("a", "done"), row("b", "picked_up"), row("c", "checked_in", [])],
      },
      { title: "U12", phase: "live", cancelled: false, arrivals: [row("d", "in_session", [])] },
      { title: "Off", phase: "finished", cancelled: true, arrivals: [row("e", "done", [])] },
    ],
  };
  const alerts = deskAlerts(board, 2);
  assert.deepEqual(
    alerts.map((a) => [a.kind, a.count]),
    [
      ["latePickup", 2],
      ["visitorUnescorted", 1],
      ["noPickupPeople", 2],
      ["overdue", 2],
    ],
  );
  assert.deepEqual(alerts[0].names, ["A", "C"]);
  assert.deepEqual(deskAlerts(undefined, 0), []);
  assert.deepEqual(
    deskAlerts(
      {
        visitorAlerts: 0,
        sessions: [{ ...board.sessions[1], arrivals: [row("x", "not_coming", [])] }],
      },
      0,
    ),
    [],
  );
});
