import assert from "node:assert/strict";
import { test } from "node:test";

import {
  errorCategoryOf,
  errorViewOf,
  isCancelledLike,
  isNetworkLike,
  isNotAvailableLike,
  isStepUpLike,
  requestIdOfError,
  waitOfError,
} from "../error-view.function.ts";

const err = (code: string, extra: object = {}) => ({ code, ...extra });

test("a cancelled call is no failure: nothing is drawn", () => {
  assert.equal(isCancelledLike({ kind: "cancelled" }), true);
  assert.equal(isCancelledLike({ name: "CancelledError" }), true);
  assert.equal(errorViewOf({ kind: "cancelled" }), null);
  assert.equal(errorViewOf({ name: "CancelledError", message: "x" }), null);
});

test("the network gone is its own category, whether typed or a bare TypeError", () => {
  assert.equal(isNetworkLike(err("unavailable", { kind: "network" })), true);
  assert.equal(isNetworkLike(new TypeError("Failed to fetch")), true);
  assert.equal(isNetworkLike(err("unavailable")), false);
  assert.equal(isNetworkLike({ kind: "cancelled" }), false);
  assert.equal(errorCategoryOf(new TypeError("Failed to fetch")), "network");
  assert.deepEqual(errorViewOf(err("unavailable", { kind: "network", requestId: "r1" })), {
    category: "network",
    action: "retry",
  });
});

test("a principal that is not allowed is a plain 'not available' with no next step", () => {
  assert.equal(isNotAvailableLike(err("not_found", { reason: "principal_not_allowed" })), true);
  assert.equal(
    isNotAvailableLike(err("not_found", { reason: "authority_principal_required" })),
    true,
  );
  assert.equal(isNotAvailableLike(err("not_found")), false);
  assert.deepEqual(errorViewOf(err("not_found", { reason: "principal_not_allowed" })), {
    category: "not_available",
    action: "none",
  });
  // An ordinary not found stays one.
  assert.equal(errorCategoryOf(err("not_found")), "not_found");
});

test("a refusal that asks for a recent proof or the second factor opens the step-up", () => {
  assert.equal(isStepUpLike(err("failed_precondition", { reason: "reauth_required" })), true);
  assert.equal(isStepUpLike(err("permission_denied", { reason: "reauth_required" })), true);
  assert.equal(
    isStepUpLike(err("failed_precondition", { reason: "second_factor_required" })),
    true,
  );
  assert.equal(isStepUpLike(err("failed_precondition", { reason: "last_holder" })), false);
  assert.equal(
    errorViewOf(err("failed_precondition", { reason: "reauth_required" }))?.action,
    "step_up",
  );
  assert.equal(
    errorViewOf(err("failed_precondition", { reason: "second_factor_required" }))?.category,
    "second_factor",
  );
});

test("a stale revision is a conflict, loaded again", () => {
  assert.deepEqual(errorViewOf(err("aborted", { reason: "stale_revision" })), {
    category: "conflict",
    action: "reload",
  });
});

test("a rate limit that named its wait is counted down; one that did not is a plain retry", () => {
  assert.deepEqual(errorViewOf(err("resource_exhausted", { retryAfterSeconds: 30 })), {
    category: "rate_limited",
    action: "wait",
    retryAfterSeconds: 30,
  });
  assert.deepEqual(errorViewOf(err("resource_exhausted")), {
    category: "rate_limited",
    action: "retry",
  });
  // A service that is resting and said when to come back waits as well.
  assert.deepEqual(errorViewOf(err("unavailable", { retryAfterSeconds: 12 })), {
    category: "unavailable",
    action: "wait",
    retryAfterSeconds: 12,
  });
  assert.deepEqual(errorViewOf(err("unavailable")), { category: "unavailable", action: "retry" });
});

test("no access, validation, expiry and anything unknown are classed plainly", () => {
  assert.equal(errorViewOf(err("permission_denied"))?.action, "none");
  assert.equal(errorViewOf(err("invalid_argument"))?.category, "validation");
  assert.equal(errorViewOf(err("unauthenticated"))?.category, "expired");
  assert.equal(errorViewOf(err("unauthenticated"))?.action, "reload");
  assert.equal(errorViewOf(new Error("boom"))?.category, "server");
  assert.equal(errorViewOf(new Error("boom"))?.action, "retry");
  assert.equal(errorViewOf("text")?.category, "server");
  assert.equal(errorViewOf(err("something_new"))?.category, "server");
});

test("the server's reference travels with a failure the server answered, never a network one", () => {
  assert.equal(requestIdOfError(err("unavailable", { requestId: "req_9" })), "req_9");
  assert.equal(requestIdOfError(err("unavailable", { requestId: "" })), undefined);
  assert.equal(requestIdOfError(null), undefined);
  assert.equal(errorViewOf(err("permission_denied", { requestId: "req_2" }))?.requestId, "req_2");
});

test("the wait is only read from the two families that carry one", () => {
  assert.equal(waitOfError(err("resource_exhausted", { retryAfterSeconds: 4.1 })), 5);
  assert.equal(waitOfError(err("permission_denied", { retryAfterSeconds: 4 })), undefined);
  assert.equal(waitOfError(err("unavailable", { retryAfterSeconds: 0 })), undefined);
});
