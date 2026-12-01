import assert from "node:assert/strict";
import { test } from "node:test";

import { isStepUpFailure, knownFields, writeFailureOf } from "../write-failure.function.ts";

const err = (code: string, extra: object = {}) => ({ code, details: [], ...extra });

test("a cancelled call is no failure", () => {
  assert.equal(writeFailureOf({ kind: "cancelled" }), null);
});

test("a step-up refusal is asked on the step-up sheet, never answered with a toast", () => {
  const failure = writeFailureOf(err("permission_denied", { reason: "reauth_required" }));
  assert.deepEqual(failure, { kind: "step_up" });
  assert.equal(isStepUpFailure(failure), true);
  assert.equal(
    isStepUpFailure(
      writeFailureOf(err("failed_precondition", { reason: "second_factor_required" })),
    ),
    true,
  );
  assert.equal(isStepUpFailure(writeFailureOf(err("permission_denied"))), false);
});

test("a principal that is not allowed reads as a plain not available", () => {
  assert.deepEqual(writeFailureOf(err("not_found", { reason: "principal_not_allowed" })), {
    kind: "not_available",
  });
  assert.deepEqual(writeFailureOf(err("not_found")), { kind: "other" });
});

test("a stale revision is `aborted`: the record is reloaded, nothing was written", () => {
  assert.deepEqual(writeFailureOf(err("aborted", { reason: "stale_revision" })), { kind: "stale" });
});

test("field errors name the fields; a person in the words is its own kind", () => {
  const fields = writeFailureOf(
    err("invalid_argument", {
      details: [
        { field: "label", message: "x" },
        { field: "saml.entityId", message: "y" },
      ],
    }),
  );
  assert.equal(fields?.kind, "fields");
  assert.deepEqual(knownFields(fields, ["label", "saml", "oidc"] as const), ["label", "saml"]);

  const person = writeFailureOf(
    err("invalid_argument", {
      reason: "person_in_text",
      details: [{ field: "name", message: "x" }],
    }),
  );
  assert.deepEqual(person, { kind: "person", fields: ["name"] });
  assert.deepEqual(knownFields(person, ["name", "scopes"] as const), ["name"]);
});

test("a refusal with a reason carries it for the screen's own words", () => {
  assert.deepEqual(writeFailureOf(err("failed_precondition", { reason: "last_holder" })), {
    kind: "refused",
    reason: "last_holder",
  });
  assert.deepEqual(writeFailureOf(err("failed_precondition")), { kind: "other" });
});

test("a rate limit keeps the seconds the server asked to wait", () => {
  assert.deepEqual(writeFailureOf(err("resource_exhausted", { retryAfterSeconds: 30 })), {
    kind: "limited",
    retryAfterSeconds: 30,
  });
});

test("only a network failure is offline", () => {
  assert.deepEqual(writeFailureOf(err("unavailable", { kind: "network" })), { kind: "offline" });
  assert.deepEqual(writeFailureOf(err("unavailable")), { kind: "other" });
  assert.deepEqual(writeFailureOf(new TypeError("x")), { kind: "other" });
});
