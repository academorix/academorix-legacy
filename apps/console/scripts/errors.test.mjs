#!/usr/bin/env node
/* Spec 051 D10: every failure lands in one of the error categories, each with one next step. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ACTION,
  classifyError,
  ERROR_CATEGORIES,
  fieldErrorsOf,
  mapFieldErrors,
  serverMessage,
  unavailableService,
} from "../src/components/platform/errors.ts";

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
