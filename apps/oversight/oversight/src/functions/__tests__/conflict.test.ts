import assert from "node:assert/strict";
import { test } from "node:test";

import {
  changedUnder,
  isStaleRevision,
  revisionToSend,
  startGuard,
  stepGuard,
  withRevision,
} from "../conflict.function.ts";

const aborted = (reason?: string) => ({ code: "aborted", ...(reason ? { reason } : {}) });

test("a stale revision is `aborted` with its reason, or with none; nothing else is", () => {
  assert.equal(isStaleRevision(aborted("stale_revision")), true);
  assert.equal(isStaleRevision(aborted()), true);
  assert.equal(isStaleRevision(aborted("something_else")), false);
  assert.equal(isStaleRevision({ code: "failed_precondition", reason: "stale_revision" }), false);
  assert.equal(isStaleRevision({ kind: "cancelled", code: "aborted" }), false);
  assert.equal(isStaleRevision(null), false);
  assert.equal(isStaleRevision("aborted"), false);
});

test("the form sends the revision the person saw", () => {
  const guard = startGuard("rev-3");
  assert.equal(revisionToSend(guard), "rev-3");
  assert.deepEqual(withRevision(guard), { revision: "rev-3" });
  // A record with no revision sends none: the write applies to whatever is current.
  assert.deepEqual(withRevision(startGuard(undefined)), {});
});

test("a stale answer marks the form changed and keeps the baseline until the record is loaded again", () => {
  const first = stepGuard(startGuard("rev-3"), {
    type: "write_failed",
    error: aborted("stale_revision"),
  });
  assert.equal(first.state.stale, true);
  assert.equal(first.state.baseline, "rev-3");
  assert.equal(first.renewIntent, false);
  assert.equal(changedUnder(first.state, "rev-3"), true);
});

test("another failure leaves the guard as it was", () => {
  const before = startGuard("rev-3");
  for (const error of [
    { code: "invalid_argument", details: [] },
    { code: "permission_denied" },
    { code: "unavailable", kind: "network" },
    { kind: "cancelled" },
  ]) {
    const step = stepGuard(before, { type: "write_failed", error });
    assert.deepEqual(step.state, before);
    assert.equal(step.renewIntent, false);
  }
});

test("loading the current version takes its revision and a new idempotency key", () => {
  const stale = stepGuard(startGuard("rev-3"), { type: "write_failed", error: aborted() }).state;
  const reloaded = stepGuard(stale, { type: "reloaded", revision: "rev-4" });
  assert.deepEqual(reloaded.state, { baseline: "rev-4", stale: false });
  assert.equal(reloaded.renewIntent, true);
  assert.equal(revisionToSend(reloaded.state), "rev-4");
  assert.equal(changedUnder(reloaded.state, "rev-4"), false);
});

test("a record read again with another revision is a change under the form, before anything is sent", () => {
  const guard = startGuard("rev-3");
  assert.equal(changedUnder(guard, "rev-3"), false);
  assert.equal(changedUnder(guard, "rev-4"), true);
  // Still waiting for the first read, or a record that has no revision: nothing to compare.
  assert.equal(changedUnder(guard, undefined), false);
  assert.equal(changedUnder(startGuard(undefined), "rev-1"), false);
});

test("our own saved write moves the baseline to the version it made, and the hook renews the key itself", () => {
  const guard = startGuard("rev-3");
  const step = stepGuard(guard, { type: "saved", revision: "rev-4" });
  assert.deepEqual(step.state, { baseline: "rev-4", stale: false });
  assert.equal(step.renewIntent, false);
  // The record then reads with that revision: no change under the form.
  assert.equal(changedUnder(step.state, "rev-4"), false);
  // An answer with no revision leaves the guard as it was.
  assert.deepEqual(stepGuard(guard, { type: "saved", revision: undefined }).state, guard);
});
