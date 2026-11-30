import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canStartErasure,
  cancelBlock,
  confirmationReady,
  endedAtProblem,
  endedAtValue,
  erasureProgress,
  erasureStage,
  exitDeadline,
  nameMatches,
} from "../erasure.function.ts";

const NOW = Date.parse("2027-04-01T12:00:00.000Z");

test("the stage follows the academy's status", () => {
  assert.equal(erasureStage({ status: "active" }), "none");
  assert.equal(erasureStage({ status: "setup" }), "none");
  assert.equal(erasureStage({ status: "suspended" }), "none");
  assert.equal(erasureStage({ status: "closing" }), "closing");
  assert.equal(erasureStage({ status: "erasing" }), "erasing");
  assert.equal(erasureStage({ status: "erased" }), "erased");
});

test("only a running academy can be closed and erased", () => {
  assert.equal(canStartErasure({ status: "active" }), true);
  assert.equal(canStartErasure({ status: "setup" }), true);
  for (const status of ["closing", "erasing", "erased", "suspended"])
    assert.equal(canStartErasure({ status }), false, status);
});

test("take back: an operator-started closure, before erase_after only", () => {
  const closing = { status: "closing", source: "operator", eraseAfter: "2027-04-02T00:00:00.000Z" };
  assert.equal(cancelBlock(closing, NOW), null);
  assert.equal(
    cancelBlock({ ...closing, eraseAfter: "2027-04-01T12:00:00.000Z" }, NOW),
    "past_erase_after",
  );
  assert.equal(cancelBlock({ ...closing, eraseAfter: null }, NOW), "past_erase_after");
  assert.equal(cancelBlock({ ...closing, source: "owner" }, NOW), "owner_started");
  assert.equal(cancelBlock({ ...closing, status: "erasing" }, NOW), "not_closing");
  assert.equal(cancelBlock({ ...closing, status: "active", source: null }, NOW), "not_closing");
});

test("the confirmation is there once the academy is erased", () => {
  assert.equal(confirmationReady({ status: "erased" }), true);
  assert.equal(confirmationReady({ status: "erasing" }), false);
});

test("the typed name must be the academy's name exactly", () => {
  assert.equal(nameMatches("Falcons FC", "Falcons FC"), true);
  assert.equal(nameMatches("  Falcons FC ", "Falcons FC"), true);
  assert.equal(nameMatches("falcons fc", "Falcons FC"), false);
  assert.equal(nameMatches("Falcons", "Falcons FC"), false);
  assert.equal(nameMatches("", ""), false);
});

test("the agreement end date: optional, a real day, today or earlier", () => {
  assert.equal(endedAtProblem("", NOW), null);
  assert.equal(endedAtProblem("2027-03-14", NOW), null);
  assert.equal(endedAtProblem("2027-04-01", NOW), null);
  assert.equal(endedAtProblem("2027-04-02", NOW), "future");
  assert.equal(endedAtProblem("2027-02-30", NOW), "invalid");
  assert.equal(endedAtProblem("14/03/2027", NOW), "invalid");
  assert.equal(endedAtValue(""), null);
  assert.equal(endedAtValue("2027-03-14"), "2027-03-14T00:00:00.000Z");
});

test("clause 9.3: erasure is complete within 90 days of the end", () => {
  assert.equal(exitDeadline("2027-03-14"), "2027-06-12T00:00:00.000Z");
  assert.equal(exitDeadline(""), null);
  assert.equal(exitDeadline("not a day"), null);
});

test("progress counts the services that reported out of all expected", () => {
  assert.deepEqual(erasureProgress({ reported: ["files", "people"], waiting: ["commerce"] }), {
    reported: 2,
    total: 3,
  });
  assert.deepEqual(erasureProgress({ reported: [], waiting: [] }), { reported: 0, total: 0 });
});
