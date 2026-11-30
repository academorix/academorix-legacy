import assert from "node:assert/strict";
import { test } from "node:test";

import { failureMessageOf, isAnnouncedEverywhere } from "../failure-message.function.ts";
import { writeFailureOf } from "../write-failure.function.ts";

const err = (code: string, extra: object = {}) => ({ code, details: [], ...extra });

test("a step-up has no sentence: the sheet that opens is the answer", () => {
  assert.equal(failureMessageOf({ kind: "step_up" }), null);
  assert.equal(failureMessageOf({ kind: "second_factor" }), null);
  assert.equal(failureMessageOf(null), null);
});

test("each kind of refusal names one catalogue sentence", () => {
  assert.deepEqual(failureMessageOf({ kind: "not_available" }), {
    key: "oversight.kit.error.not_available.title",
  });
  assert.deepEqual(failureMessageOf({ kind: "stale" }), {
    key: "oversight.settings.error.aborted",
  });
  assert.deepEqual(failureMessageOf({ kind: "permission" }), {
    key: "oversight.settings.error.permission_denied",
  });
  assert.deepEqual(failureMessageOf({ kind: "offline" }), { key: "oversight.write.offline" });
  assert.deepEqual(failureMessageOf({ kind: "person", fields: ["reason"] }), {
    key: "oversight.person.refused",
  });
  assert.deepEqual(failureMessageOf({ kind: "fields", fields: [], reasons: {} }), {
    key: "oversight.settings.error.invalid_argument",
  });
  assert.deepEqual(failureMessageOf({ kind: "other" }), {
    key: "oversight.settings.error.generic",
  });
});

test("a named refusal tries its own sentence first, under the screen's prefix", () => {
  assert.deepEqual(
    failureMessageOf(
      { kind: "refused", reason: "last_holder" },
      "oversight.settings.officials.error.",
    ),
    {
      key: "oversight.settings.error.failed_precondition",
      tryFirst: "oversight.settings.officials.error.last_holder",
    },
  );
});

test("a rate limit says the wait as a clock when the server named one", () => {
  assert.deepEqual(failureMessageOf({ kind: "limited", retryAfterSeconds: 45 }), {
    key: "oversight.write.limitedFor",
    values: { time: "0:45" },
  });
  assert.deepEqual(failureMessageOf({ kind: "limited", retryAfterSeconds: 125 }), {
    key: "oversight.write.limitedFor",
    values: { time: "2:05" },
  });
  assert.deepEqual(failureMessageOf({ kind: "limited" }), {
    key: "oversight.settings.error.resource_exhausted",
  });
});

test("the app speaks for no connection, a wait, not available and the step-up, and for nothing else", () => {
  const announced = (e: unknown) => isAnnouncedEverywhere(writeFailureOf(e));
  assert.equal(announced(err("unavailable", { kind: "network" })), true);
  assert.equal(announced(err("resource_exhausted", { retryAfterSeconds: 9 })), true);
  assert.equal(announced(err("not_found", { reason: "principal_not_allowed" })), true);
  assert.equal(announced(err("permission_denied", { reason: "reauth_required" })), true);
  assert.equal(announced(err("failed_precondition", { reason: "second_factor_required" })), true);
  // A refusal with a better sentence of the screen's own stays the screen's.
  assert.equal(announced(err("aborted", { reason: "stale_revision" })), false);
  assert.equal(announced(err("invalid_argument", { reason: "person_in_text" })), false);
  assert.equal(announced(err("failed_precondition", { reason: "last_holder" })), false);
  assert.equal(announced(err("permission_denied")), false);
  assert.equal(announced(err("unavailable")), false);
  assert.equal(announced({ kind: "cancelled" }), false);
});
