/**
 * @file step-up-model.test.ts
 * @description The "Confirm it's you" page model (ACA-3565): board order, the stored value as a
 * draft, row edits and the save bar's line.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_STEP_UP_POLICY } from "@academorix/domain";

import {
  ALWAYS_ROWS,
  OPTIONAL_ROWS,
  draftFrom,
  saveLine,
  windowId,
  windowOf,
  withAmount,
  withMinutes,
  withOn,
} from "../step-up-model.ts";

test("lists the seven always-asked rows in the board's order with their window", () => {
  assert.deepEqual(
    ALWAYS_ROWS.map((r) => [r.action, r.everyTime]),
    [
      ["payoutBank", true],
      ["payrollBankFile", false],
      ["closeAcademy", true],
      ["ownershipTransfer", true],
      ["appInstall", false],
      ["apiAccess", false],
      ["privilegedRole", false],
    ],
  );
  assert.ok(ALWAYS_ROWS.every((r) => r.minutes === 10));
  assert.deepEqual(OPTIONAL_ROWS, ["refunds", "teamDelete", "messageAllFamilies", "roleChange"]);
});

test("reads a stored value, and the default for anything that isn't one", () => {
  const stored = withOn(DEFAULT_STEP_UP_POLICY, "teamDelete", true);
  assert.deepEqual(draftFrom(stored), stored);
  assert.deepEqual(draftFrom(null), DEFAULT_STEP_UP_POLICY);
  assert.deepEqual(draftFrom({ teamDelete: true }), DEFAULT_STEP_UP_POLICY);
});

test("edits one row at a time and keeps the amount in whole minor units", () => {
  const p = withMinutes(withOn(DEFAULT_STEP_UP_POLICY, "roleChange", true), "roleChange", 30);
  assert.deepEqual(p.roleChange, { on: true, minutes: 30 });
  assert.deepEqual(p.teamDelete, DEFAULT_STEP_UP_POLICY.teamDelete);
  assert.equal(withAmount(p, 145_000).refunds.amountMinor, 145_000);
  assert.equal(withAmount(p, null), p);
  assert.equal(withAmount(p, 1.5), p);
  assert.equal(withAmount(p, -1), p);
});

test("names the row switched on or off on the save bar", () => {
  const saved = DEFAULT_STEP_UP_POLICY;
  assert.deepEqual(saveLine(saved, withOn(saved, "teamDelete", true)), {
    kind: "asked",
    action: "teamDelete",
  });
  const on = withOn(saved, "roleChange", true);
  assert.deepEqual(saveLine(on, withOn(on, "roleChange", false)), {
    kind: "notAsked",
    action: "roleChange",
  });
  assert.deepEqual(saveLine(saved, withMinutes(saved, "refunds", 5)), { kind: "edited" });
});

test("maps the window choices to the segmented control's ids and back", () => {
  assert.equal(windowId(5), "5");
  assert.equal(windowOf("30"), 30);
  assert.equal(windowOf(windowId(10)), 10);
});
