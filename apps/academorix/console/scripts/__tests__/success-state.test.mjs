#!/usr/bin/env node
/* T14: the shared success state's outcome, counts and countdown are pure. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AUTO_CLOSE_OPTIONS,
  DEFAULT_PREFERENCES,
  autoCloseSeconds,
  sanitizePreferences,
} from "../../src/components/platform/preferences-model.ts";
import {
  autoDismisses,
  resolveAutoDismissSeconds,
  shownCounts,
  successOutcome,
  tick,
} from "../../src/components/platform/success-state-model.ts";

test("the outcome reads from the failures", () => {
  assert.equal(successOutcome(undefined), "done");
  assert.equal(successOutcome({ created: 3, failed: 0 }), "done");
  assert.equal(successOutcome({ created: 3, failed: 1 }), "partial");
  assert.equal(successOutcome({ updated: 2, failed: 1 }), "partial");
  assert.equal(successOutcome({ created: 0, failed: 2 }), "failed");
});

test("only a step where nothing failed closes itself", () => {
  assert.equal(autoDismisses({ created: 3 }, 10), true);
  assert.equal(autoDismisses({ created: 3, failed: 1 }, 10), false);
  assert.equal(autoDismisses({ created: 3 }, 0), false);
});

test("counts keep a fixed order and drop empty ones except created", () => {
  assert.deepEqual(shownCounts({ failed: 1, skipped: 0, created: 0, updated: 2 }), [
    "created",
    "updated",
    "failed",
  ]);
  assert.deepEqual(shownCounts(undefined), []);
});

test("the countdown holds while hidden and stops at zero", () => {
  assert.equal(tick(5, true), 4);
  assert.equal(tick(5, false), 5);
  assert.equal(tick(0, true), 0);
});

test("close finished steps: Off, 5, 10 (default) or 20 seconds", () => {
  assert.deepEqual([...AUTO_CLOSE_OPTIONS], ["off", "5", "10", "20"]);
  assert.equal(DEFAULT_PREFERENCES.autoClose, "10");
  assert.equal(autoCloseSeconds("off"), 0);
  assert.equal(autoCloseSeconds("5"), 5);
  assert.equal(autoCloseSeconds(DEFAULT_PREFERENCES.autoClose), 10);
  assert.equal(autoCloseSeconds("20"), 20);
  assert.equal(sanitizePreferences({ autoClose: "15" }).autoClose, "10");
  assert.equal(sanitizePreferences({ autoClose: "off" }).autoClose, "off");
});

test("the preference sets the countdown; Off and a step's own 0 keep it open", () => {
  assert.equal(resolveAutoDismissSeconds(10), 10);
  assert.equal(resolveAutoDismissSeconds(20, undefined), 20);
  assert.equal(resolveAutoDismissSeconds(5, 10), 5);
  assert.equal(resolveAutoDismissSeconds(0, 10), 0);
  assert.equal(resolveAutoDismissSeconds(10, 0), 0);
  assert.equal(resolveAutoDismissSeconds(-3), 0);
  assert.equal(resolveAutoDismissSeconds(Number.NaN), 0);
  // Off never closes, even when nothing failed.
  assert.equal(
    autoDismisses({ created: 3 }, resolveAutoDismissSeconds(autoCloseSeconds("off"))),
    false,
  );
  // A failure still keeps the step open whatever the preference.
  assert.equal(autoDismisses({ created: 3, failed: 1 }, resolveAutoDismissSeconds(20)), false);
});
