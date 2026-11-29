import { describe, expect, it } from "vitest";

import { PASSKEY_FAILURE_CODES, passkeyFailureCode, passkeyFailureKind } from "./passkey-failure";

/*
 * ACA-2707: a failed passkey ceremony in plain words, and the one value the page reports (the
 * browser's error name, read strictly against the server's list).
 */

const dom = (name: string, message = "detail the page never sends") =>
  Object.assign(new Error(message), { name });

describe("passkey failure", () => {
  it("reads only the error name, strictly", () => {
    expect(passkeyFailureCode(dom("NotAllowedError"))).toBe("NotAllowedError");
    expect(passkeyFailureCode(dom("SecurityError"))).toBe("SecurityError");
    expect(passkeyFailureCode(dom("SomethingElse"))).toBe("other");
    expect(passkeyFailureCode(dom("other"))).toBe("other");
    expect(passkeyFailureCode("NotAllowedError")).toBe("other");
    expect(passkeyFailureCode(null)).toBe("other");
  });

  it("cancel, abort and timeout are 'Try again'", () => {
    for (const c of ["NotAllowedError", "AbortError", "TimeoutError"] as const)
      expect(passkeyFailureKind(c)).toBe("not_used");
  });

  it("an RP ID mismatch is another Academorix address", () => {
    expect(passkeyFailureKind("SecurityError")).toBe("other_address");
  });

  it("no matching credential is no passkey for this address on this device", () => {
    expect(passkeyFailureKind("InvalidStateError")).toBe("none_here");
    expect(passkeyFailureKind("NotFoundError")).toBe("none_here");
  });

  it("everything else is the generic line", () => {
    for (const c of ["NotSupportedError", "ConstraintError", "UnknownError", "other"] as const)
      expect(passkeyFailureKind(c)).toBe("failed");
  });

  it("matches the server's list of names", () => {
    // services/platform/identity/session-lock-rule.ts PASSKEY_CLIENT_ERRORS, in the same order.
    expect([...PASSKEY_FAILURE_CODES]).toEqual([
      "NotAllowedError",
      "AbortError",
      "TimeoutError",
      "SecurityError",
      "InvalidStateError",
      "NotSupportedError",
      "NotFoundError",
      "ConstraintError",
      "UnknownError",
      "other",
    ]);
  });
});
