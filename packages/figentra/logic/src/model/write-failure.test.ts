import { describe, expect, it } from "vitest";

import { isStepUpFailure, knownFields, needsReload, writeFailureOf } from "./write-failure";

const err = (code: string, extra: object = {}) => ({ code, details: [], ...extra });

describe("writeFailureOf", () => {
  it("reads a cancelled call as no failure", () => {
    expect(writeFailureOf({ kind: "cancelled" })).toBeNull();
  });

  it("reads a step-up refusal as the step-up sheet's business, never a toast", () => {
    const failure = writeFailureOf(err("permission_denied", { reason: "reauth_required" }));
    expect(failure).toEqual({ kind: "step_up" });
    expect(isStepUpFailure(failure)).toBe(true);
    expect(
      isStepUpFailure(
        writeFailureOf(err("failed_precondition", { reason: "second_factor_required" })),
      ),
    ).toBe(true);
    expect(isStepUpFailure(writeFailureOf(err("permission_denied")))).toBe(false);
    expect(isStepUpFailure(null)).toBe(false);
  });

  it("reads a principal that is not allowed as a plain not available", () => {
    expect(writeFailureOf(err("not_found", { reason: "principal_not_allowed" }))).toEqual({
      kind: "not_available",
    });
    expect(writeFailureOf(err("not_found"))).toEqual({ kind: "other" });
  });

  it("reads `aborted` as stale: reload, nothing was written", () => {
    expect(writeFailureOf(err("aborted", { reason: "stale_revision" }))).toEqual({ kind: "stale" });
    expect(writeFailureOf(err("aborted"))).toEqual({ kind: "stale" });
  });

  it("names the fields of a validation error, and a person in the words is its own kind", () => {
    const fields = writeFailureOf(
      err("invalid_argument", {
        details: [
          { field: "label", message: "x" },
          { field: "saml.entityId", reason: "too_long" },
        ],
      }),
    );
    expect(fields).toEqual({
      kind: "fields",
      fields: ["label", "saml.entityId"],
      reasons: { "saml.entityId": "too_long" },
    });
    expect(knownFields(fields, ["label", "saml", "oidc"] as const)).toEqual(["label", "saml"]);

    const person = writeFailureOf(
      err("invalid_argument", {
        reason: "person_in_text",
        details: [{ field: "name", message: "x" }],
      }),
    );
    expect(person).toEqual({ kind: "person", fields: ["name"] });
    expect(knownFields(person, ["name", "scopes"] as const)).toEqual(["name"]);
  });

  it("carries a refusal's reason for the screen's own words", () => {
    expect(writeFailureOf(err("failed_precondition", { reason: "last_holder" }))).toEqual({
      kind: "refused",
      reason: "last_holder",
    });
    expect(writeFailureOf(err("failed_precondition"))).toEqual({ kind: "other" });
  });

  it("keeps the seconds a rate limit asked to wait", () => {
    expect(writeFailureOf(err("resource_exhausted", { retryAfterSeconds: 30 }))).toEqual({
      kind: "limited",
      retryAfterSeconds: 30,
    });
    expect(writeFailureOf(err("resource_exhausted"))).toEqual({ kind: "limited" });
  });

  it("calls only a network failure offline", () => {
    expect(writeFailureOf(err("unavailable", { kind: "network" }))).toEqual({ kind: "offline" });
    expect(writeFailureOf(err("unavailable"))).toEqual({ kind: "other" });
    expect(writeFailureOf(new TypeError("x"))).toEqual({ kind: "other" });
    expect(writeFailureOf("boom")).toEqual({ kind: "other" });
    expect(writeFailureOf(null)).toEqual({ kind: "other" });
  });

  it("maps permission_denied without a reason to permission", () => {
    expect(writeFailureOf(err("permission_denied"))).toEqual({ kind: "permission" });
  });
});

describe("needsReload (the agreed meaning of `aborted`)", () => {
  it("is true for a stale write and for nothing else", () => {
    expect(needsReload(writeFailureOf(err("aborted")))).toBe(true);
    expect(needsReload(writeFailureOf(err("permission_denied")))).toBe(false);
    expect(needsReload(writeFailureOf(err("unavailable", { kind: "network" })))).toBe(false);
    expect(needsReload(null)).toBe(false);
  });
});
