/*
 * The grant drawer's end date (ACA-2885, after B2): an unchanged day is never resent, so a restricted
 * grant whose end is not at 23:59:59Z can have its note changed; a changed day is always sent, so
 * the server's B2 check still sees every later or open end.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { grantChangeInput, grantEnd, grantEndDay } from "../grant-change-model.ts";

/** A dsl grant given through the API, ending mid-morning (UTC). */
const MORNING = "2026-12-15T09:30:00.000Z";

describe("grant end day", () => {
  it("shows the stored end's UTC day, or none", () => {
    assert.equal(grantEndDay(MORNING), "2026-12-15");
    assert.equal(grantEndDay(null), null);
    assert.equal(grantEndDay(undefined), null);
    assert.equal(grantEndDay(""), null);
  });
});

describe("grant end", () => {
  it("keeps the stored end exactly when the day is unchanged", () => {
    assert.deepEqual(grantEnd(MORNING, "2026-12-15"), { expiresAt: MORNING, changed: false });
    assert.deepEqual(grantEnd(null, null), { expiresAt: null, changed: false });
    assert.deepEqual(grantEnd(null, ""), { expiresAt: null, changed: false });
    assert.deepEqual(grantEnd(undefined, null), { expiresAt: null, changed: false });
  });
  it("ends a changed day at its last second in UTC", () => {
    assert.deepEqual(grantEnd(MORNING, "2026-12-20"), {
      expiresAt: "2026-12-20T23:59:59Z",
      changed: true,
    });
    assert.deepEqual(grantEnd(null, "2026-12-20"), {
      expiresAt: "2026-12-20T23:59:59Z",
      changed: true,
    });
  });
  it("makes a cleared day an open end, and says it changed", () => {
    assert.deepEqual(grantEnd(MORNING, null), { expiresAt: null, changed: true });
    assert.deepEqual(grantEnd(MORNING, ""), { expiresAt: null, changed: true });
  });
});

describe("grant change input", () => {
  const base = {
    idempotencyKey: "idem-1",
    id: "grt_dsl",
    current: MORNING,
    conditions: ["own-teams"],
  };

  it("editing only the note of a mid-morning restricted grant leaves the end out", () => {
    const input = grantChangeInput({ ...base, day: "2026-12-15", note: "Covers the spring camp" });
    assert.equal("expiresAt" in input, false, "an unchanged day is never resent");
    assert.deepEqual(input, {
      idempotencyKey: "idem-1",
      id: "grt_dsl",
      note: "Covers the spring camp",
      conditions: ["own-teams"],
    });
  });

  it("a later day is sent, so the server's B2 check sees the extension", () => {
    const input = grantChangeInput({ ...base, day: "2026-12-16", note: null });
    assert.equal(input.expiresAt, "2026-12-16T23:59:59Z");
    assert.ok(Date.parse(input.expiresAt ?? "") > Date.parse(MORNING));
  });

  it("the same day is not dressed up as 23:59:59Z (which would be later than the stored end)", () => {
    const input = grantChangeInput({ ...base, day: "2026-12-15", note: null });
    assert.equal(input.expiresAt, undefined);
  });

  it("a cleared day is sent as an open end (null), so B2 still refuses it on a restricted grant", () => {
    const input = grantChangeInput({ ...base, day: null, note: null });
    assert.equal("expiresAt" in input, true);
    assert.equal(input.expiresAt, null);
  });

  it("an earlier day is sent (ending sooner stays allowed)", () => {
    const input = grantChangeInput({ ...base, day: "2026-12-10", note: null });
    assert.equal(input.expiresAt, "2026-12-10T23:59:59Z");
    assert.ok(Date.parse(input.expiresAt ?? "") < Date.parse(MORNING));
  });

  it("an open-ended grant with no day picked sends no end", () => {
    const input = grantChangeInput({ ...base, current: null, day: null, note: "x" });
    assert.equal("expiresAt" in input, false);
  });

  it("copies the conditions, never shares the form's array", () => {
    const conditions = ["own-teams"];
    const input = grantChangeInput({ ...base, conditions, day: "2026-12-15", note: null });
    assert.deepEqual(input.conditions, conditions);
    assert.notEqual(input.conditions, conditions);
  });
});
