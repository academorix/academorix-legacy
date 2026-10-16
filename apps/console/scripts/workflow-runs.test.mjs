#!/usr/bin/env node
/*
 * Backlog 14.15: Settings → Background processes. The list filters become the server query
 * ("Needs attention" is its own flag, never a state), every run / step state maps to a chip and
 * a timeline tone (so state is never colour alone), and unknown names stay readable.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ATTENTION_FILTER,
  humanise,
  RUN_LIFECYCLE,
  runQuery,
  showsDueAt,
  STEP_LIFECYCLE,
  stepTone,
} from "../src/components/dashboard/workflows/model.ts";

const ALL = "__all__";

test("no filter: one service, newest first, a page of 50", () => {
  assert.deepEqual(runQuery("notifications", ALL, ALL, ALL), {
    service: "notifications",
    limit: 50,
  });
});

test("a state filter is the state; Needs attention is the attention flag", () => {
  assert.deepEqual(runQuery("tenancy", "failed", ALL, ALL), {
    service: "tenancy",
    limit: 50,
    state: "failed",
  });
  assert.deepEqual(runQuery("commerce", ATTENTION_FILTER, "registration-billing", ALL), {
    service: "commerce",
    limit: 50,
    attention: true,
    workflow: "registration-billing",
  });
});

test("every run and step state has a chip", () => {
  for (const s of ["running", "waiting", "compensating", "done", "failed", "reverted", "cancelled"])
    assert.ok(RUN_LIFECYCLE[s], s);
  for (const s of [
    "due",
    "running",
    "waiting",
    "done",
    "skipped",
    "failed",
    "compensate_due",
    "compensating",
    "compensated",
    "compensation_failed",
    "cancelled",
  ]) {
    assert.ok(STEP_LIFECYCLE[s], s);
    assert.ok(stepTone(s), s);
  }
  assert.equal(RUN_LIFECYCLE.failed, "failed");
  assert.equal(stepTone("compensation_failed"), "danger");
  assert.equal(stepTone("compensated"), "success");
  assert.equal(stepTone("skipped"), "muted");
});

test("next-attempt times show only for steps still to run", () => {
  assert.equal(showsDueAt("due"), true);
  assert.equal(showsDueAt("waiting"), true);
  assert.equal(showsDueAt("compensate_due"), true);
  assert.equal(showsDueAt("done"), false);
  assert.equal(showsDueAt("failed"), false);
});

test("an unknown step or workflow name stays readable", () => {
  assert.equal(humanise("fall-back"), "Fall back");
  assert.equal(humanise("start_membership"), "Start membership");
});
