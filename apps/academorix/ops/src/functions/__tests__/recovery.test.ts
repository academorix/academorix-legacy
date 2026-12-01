import assert from "node:assert/strict";
import { test } from "node:test";

import { canAsk, recoveryUnderWay, recoveryView, sortRequests } from "../recovery.ts";

/*
 * ACA-2707: the requester's view of operator recovery comes from the server's answer only. An
 * approval never opens Ops: at most it lets THIS session enrol a new factor (the server's
 * `canEnrolNow`), and a session older than the approval is sent to sign in again.
 */

test("never asked: ask", () => {
  assert.equal(recoveryView(null), "none");
  assert.equal(recoveryView({ request: null, canEnrolNow: false }), "none");
  assert.ok(canAsk("none"));
});

test("waiting: no second request, the panel stays up", () => {
  const v = recoveryView({ request: { status: "pending" }, canEnrolNow: false });
  assert.equal(v, "pending");
  assert.ok(!canAsk(v));
  assert.ok(recoveryUnderWay(v));
});

test("approved: enrol only when the server says this session may", () => {
  assert.equal(
    recoveryView({ request: { status: "approved" }, canEnrolNow: false }),
    "signInAgain",
  );
  assert.equal(recoveryView({ request: { status: "approved" }, canEnrolNow: true }), "enrol");
});

test("a page flag never makes an enrolment: canEnrolNow is the server's", () => {
  // Pending with a stray flag still reads the server's answer; only the server sets it.
  assert.equal(recoveryView({ request: { status: "pending" }, canEnrolNow: false }), "pending");
});

test("declined, lapsed and used: ask again", () => {
  for (const status of ["declined", "lapsed", "used"] as const) {
    const v = recoveryView({ request: { status }, canEnrolNow: false });
    assert.ok(canAsk(v), status);
    assert.ok(!recoveryUnderWay(v), status);
  }
});

test("the approvers see open requests first, newest first", () => {
  const rows = [
    { id: "a", status: "declined" as const, createdAt: "2026-11-27T10:00:00Z" },
    { id: "b", status: "pending" as const, createdAt: "2026-11-26T10:00:00Z" },
    { id: "c", status: "pending" as const, createdAt: "2026-11-28T10:00:00Z" },
    { id: "d", status: "approved" as const, createdAt: "2026-11-28T11:00:00Z" },
  ];
  assert.deepEqual(
    sortRequests(rows).map((r) => r.id),
    ["c", "b", "d", "a"],
  );
});

test("withdrawn (ACA-2707 wave 0): back to asking, nothing under way", () => {
  const v = recoveryView({ request: { status: "cancelled" }, canEnrolNow: false });
  assert.equal(v, "none");
  assert.ok(canAsk(v));
  assert.ok(!recoveryUnderWay(v));
});
