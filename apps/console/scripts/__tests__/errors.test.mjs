#!/usr/bin/env node
/* Spec 051 D10: every failure lands in one of the error categories, each with one next step. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ACTION,
  classifyError,
  ERROR_CATEGORIES,
  failureSentence,
  fieldErrorsOf,
  mapFieldErrors,
  serverMessage,
  stableCodeOf,
  stableCodeSentence,
  unavailableService,
} from "../../src/components/platform/errors.ts";

test("server field errors map onto form fields; the rest stay form-level", () => {
  const all = fieldErrorsOf({
    details: [
      { field: "athlete.firstName", message: "First name is required" },
      { field: "athlete.firstName", message: "ignored duplicate" },
      { field: "guardians", message: "Add at least one guardian" },
    ],
  });
  assert.deepEqual(all, {
    "athlete.firstName": "First name is required",
    guardians: "Add at least one guardian",
  });
  assert.deepEqual(mapFieldErrors(all, ["firstName", "lastName"]), {
    mapped: { firstName: "First name is required" },
    rest: ["Add at least one guardian"],
  });
  assert.deepEqual(fieldErrorsOf(new Error("x")), {});
});

test("API codes, HTTP statuses and browser failures map to categories", () => {
  assert.equal(classifyError({ code: "aborted" }), "conflict");
  assert.equal(classifyError({ code: "unauthenticated" }), "expired");
  assert.equal(classifyError({ code: "permission_denied" }), "permission");
  assert.equal(classifyError({ code: "unavailable" }), "network");
  assert.equal(classifyError({ code: "unavailable", name: "NotAvailableError" }), "unavailable");
  assert.equal(classifyError({ code: "unknown", statusCode: 404 }), "not_found");
  assert.equal(classifyError({ statusCode: 502 }), "integration");
  assert.equal(classifyError(new TypeError("Failed to fetch")), "network");
  assert.equal(classifyError("boom"), "server");
});

test("each category offers one action; only validation / permission show the server's words", () => {
  assert.equal(ACTION.conflict, "reload");
  assert.equal(ACTION.expired, "signIn");
  assert.equal(ACTION.integration, "settings");
  assert.equal(
    serverMessage({ message: "Date of birth is required" }, "validation"),
    "Date of birth is required",
  );
  assert.equal(serverMessage({ message: "pg: deadlock detected" }, "server"), null);
});

test("S.37: a switched-off service says which one and why", () => {
  const off = {
    name: "NotAvailableError",
    code: "unavailable",
    service: "person-registry",
    message: "Global ID links are switched off in this region.",
  };
  assert.equal(classifyError(off), "unavailable");
  assert.equal(unavailableService(off), "person-registry");
  assert.equal(serverMessage(off, "unavailable"), off.message);
  const unmapped = {
    name: "NotAvailableError",
    code: "unavailable",
    service: null,
    message: "x has no endpoint on this server.",
  };
  assert.equal(unavailableService(unmapped), null);
  assert.equal(serverMessage(unmapped, "unavailable"), unmapped.message);
  // A server 503 "unavailable" is a retry (network), not a switched-off service.
  assert.equal(unavailableService({ code: "unavailable", service: "x" }), null);
});

test("a non-field error maps to no field errors", () => {
  assert.deepEqual(fieldErrorsOf(new Error("something went wrong")), {});
  assert.deepEqual(fieldErrorsOf({ code: "internal", message: "boom" }), {});
});

test("mapFieldErrors returns unmatched messages as rest", () => {
  const all = {
    "athlete.firstName": "First name is required",
    guardians: "Add at least one guardian",
    email: "Invalid email",
  };
  const { mapped, rest } = mapFieldErrors(all, ["firstName", "lastName"]);
  assert.deepEqual(mapped, { firstName: "First name is required" });
  assert.deepEqual(rest, ["Add at least one guardian", "Invalid email"]);
});

test("ERROR_CATEGORIES lists every category", () => {
  const expected = [
    "validation",
    "permission",
    "network",
    "conflict",
    "server",
    "not_found",
    "expired",
    "integration",
    "unavailable",
  ];
  assert.deepEqual(ERROR_CATEGORIES, expected);
});

/* Backlog K1: a known stable code shows the catalogue's text; anything else keeps the old rules. */
const catalogue = {
  "error.code.missing_permission": "You don't have permission to do this.",
  "error.code.rate_limited": "Too many attempts. Wait a moment, then try again.",
  "error.code.academy_read_only": "Choose a plan to keep working.",
  "console.error.not_found.body": "This record no longer exists.",
};
const lookup = (key, fallback) => catalogue[key] ?? fallback;

test("K1: the stable code is HttpApiError.errorCode; a bare 429 is the rate limit", () => {
  assert.equal(
    stableCodeOf({ code: "permission_denied", errorCode: "missing_permission" }),
    "missing_permission",
  );
  assert.equal(stableCodeOf({ code: "resource_exhausted", status: 429 }), "rate_limited");
  assert.equal(stableCodeOf({ statusCode: 429 }), "rate_limited");
  // A coded 429 (a quota) keeps its own code.
  assert.equal(stableCodeOf({ status: 429, errorCode: "ai_cap_reached" }), "ai_cap_reached");
  assert.equal(stableCodeOf({ code: "not_found" }), null);
  assert.equal(stableCodeOf({ errorCode: "Not A Code" }), null);
  assert.equal(stableCodeOf(null), null);
  assert.equal(stableCodeOf("boom"), null);
});

test("K1: a known code with a catalogue entry shows the catalogue's text", () => {
  const denied = {
    code: "permission_denied",
    errorCode: "missing_permission",
    message: "missing permission: athletes.create",
  };
  assert.equal(stableCodeSentence(denied, lookup), "You don't have permission to do this.");
  assert.equal(
    failureSentence(denied, "permission", lookup),
    "You don't have permission to do this.",
  );
  const readOnly = {
    code: "failed_precondition",
    errorCode: "academy_read_only",
    message: "Choose a plan to keep working",
  };
  assert.equal(failureSentence(readOnly, "validation", lookup), "Choose a plan to keep working.");
  // A category that hides the server's words still shows the code's text.
  assert.equal(
    failureSentence({ code: "resource_exhausted", status: 429 }, "server", lookup),
    "Too many attempts. Wait a moment, then try again.",
  );
});

test("K1: a generic validation code keeps the server's words, which name the field", () => {
  const cat = {
    ...catalogue,
    "error.code.invalid_input": "Some of the details are not valid. Check them and try again.",
    "error.code.invalid_id": "That record id is not valid.",
    "error.code.invalid_date": "A date or time is not valid.",
  };
  const look = (key, fallback) => cat[key] ?? fallback;
  const input = {
    code: "invalid_argument",
    errorCode: "invalid_input",
    message: "startsAt must be an ISO date-time like 2026-09-01T10:00:00Z",
  };
  assert.equal(
    failureSentence(input, "validation", look),
    "startsAt must be an ISO date-time like 2026-09-01T10:00:00Z",
  );
  assert.equal(
    failureSentence(
      {
        code: "invalid_argument",
        errorCode: "invalid_id",
        message: "Expected a athlete id (ath_…)",
      },
      "validation",
      look,
    ),
    "Expected a athlete id (ath_…)",
  );
  // No server words: the catalogue's sentence.
  assert.equal(
    failureSentence(
      { code: "invalid_argument", errorCode: "invalid_input", message: " " },
      "validation",
      look,
    ),
    "Some of the details are not valid. Check them and try again.",
  );
  // invalid_date's server message names no field: the translated sentence stays first.
  assert.equal(
    failureSentence(
      {
        code: "invalid_argument",
        errorCode: "invalid_date",
        message: "a date or time is not valid; use ISO format like 2026-09-01T10:00:00Z",
      },
      "validation",
      look,
    ),
    "A date or time is not valid.",
  );
});

test("K1: a code without a catalogue entry falls back to the server's message", () => {
  const e = {
    code: "invalid_argument",
    errorCode: "people_first_name_required",
    message: "First name is required",
  };
  assert.equal(stableCodeSentence(e, lookup), null);
  assert.equal(failureSentence(e, "validation", lookup), "First name is required");
  // No code, a category that hides the server's words: the category's copy.
  assert.equal(
    failureSentence({ code: "not_found", message: "athlete ath_1 not found" }, "not_found", lookup),
    "This record no longer exists.",
  );
  // An empty catalogue entry never blanks the toast.
  assert.equal(
    failureSentence(e, "validation", (key, fb) => (key.startsWith("error.code.") ? " " : fb)),
    "First name is required",
  );
});
