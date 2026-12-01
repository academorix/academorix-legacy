import { describe, expect, it } from "vitest";

import {
  isPasskeyCancel,
  nativePasskeyErrorName,
  PASSKEY_APPS,
  PASSKEY_CEREMONIES,
  PASSKEY_ERROR_NAMES,
  PASSKEY_FAILURE_COPY_KEYS,
  passkeyBreadcrumb,
  passkeyErrorName,
  passkeyFailure,
  passkeyFailureCopyKey,
  passkeyFailureLine,
  passkeyFailureReport,
  passkeyFailureRole,
  type PasskeyErrorName,
  type PasskeyFailureLine,
} from "../passkey-failure";

/*
 * ACA-2765: the ONE map of passkey failures every app reads (Ops, the console, the realm pages,
 * Oversight, the phone app). Every error name maps to a line and a copy key in every ceremony; the
 * report carries the three facts only. That every copy key is worded in all 15 catalogs is
 * @academorix/i18n's test (src/check/passkey-failure-copy.test.ts).
 */

const dom = (name: string, message = "a detail the page never sends") =>
  Object.assign(new Error(message), { name });

/** What each name reads as, signing in / stepping up and adding a passkey. */
const EXPECTED: Record<PasskeyErrorName, { use: PasskeyFailureLine; add: PasskeyFailureLine }> = {
  NotAllowedError: { use: "not_used", add: "not_used" },
  AbortError: { use: "not_used", add: "not_used" },
  TimeoutError: { use: "not_used", add: "not_used" },
  SecurityError: { use: "other_address", add: "other_address" },
  InvalidStateError: { use: "none_here", add: "already_here" },
  NotSupportedError: { use: "not_supported", add: "not_supported" },
  NotFoundError: { use: "none_here", add: "none_here" },
  ConstraintError: { use: "failed", add: "failed" },
  UnknownError: { use: "failed", add: "failed" },
};

describe("the shared passkey failure map", () => {
  it("maps every error name to its line in every ceremony", () => {
    for (const name of PASSKEY_ERROR_NAMES)
      for (const ceremony of PASSKEY_CEREMONIES)
        expect(passkeyFailureLine(name, ceremony), `${name} ${ceremony}`).toBe(
          ceremony === "register" ? EXPECTED[name].add : EXPECTED[name].use,
        );
  });

  it("every copy key the map can answer is reachable, and nothing else", () => {
    const used = new Set<string>();
    for (const name of PASSKEY_ERROR_NAMES)
      for (const ceremony of PASSKEY_CEREMONIES)
        for (const otherWay of [true, false])
          for (const surface of ["browser", "app"] as const)
            used.add(
              passkeyFailureCopyKey(passkeyFailureLine(name, ceremony), { otherWay, surface }),
            );
    expect([...used].sort()).toEqual([...PASSKEY_FAILURE_COPY_KEYS].sort());
    // Without another way, no key is one of the "…or use another way" ones.
    for (const name of PASSKEY_ERROR_NAMES)
      for (const ceremony of PASSKEY_CEREMONIES)
        expect(
          passkeyFailureCopyKey(passkeyFailureLine(name, ceremony), { otherWay: false }),
        ).not.toMatch(/Other$/);
  });

  it("announces a cancel politely and every real failure at once", () => {
    expect(passkeyFailureRole("not_used")).toBe("status");
    for (const line of [
      "other_address",
      "already_here",
      "not_supported",
      "none_here",
      "failed",
    ] as const)
      expect(passkeyFailureRole(line)).toBe("alert");
    expect(passkeyFailure(dom("SecurityError"), { ceremony: "step_up", otherWay: false })).toEqual({
      name: "SecurityError",
      line: "other_address",
      copyKey: "passkey.failure.otherAddress",
      role: "alert",
      cancelled: false,
    });
    expect(passkeyFailure(dom("AbortError"), { ceremony: "step_up", otherWay: true }).role).toBe(
      "status",
    );
  });

  it("reads the error name strictly: a DOMException, Better Auth's code, the message", () => {
    expect(passkeyErrorName(dom("NotAllowedError"))).toBe("NotAllowedError");
    expect(passkeyErrorName(dom("Strange"))).toBe("UnknownError");
    expect(passkeyErrorName("NotAllowedError")).toBe("UnknownError");
    expect(passkeyErrorName(null)).toBe("UnknownError");
    expect(passkeyErrorName({ name: "x", detail: "ERROR_INVALID_RP_ID" })).toBe("SecurityError");
    expect(passkeyErrorName({ name: "x", detail: "error_ceremony_aborted" })).toBe("AbortError");
    expect(passkeyErrorName(new Error("The operation is insecure. SecurityError"))).toBe(
      "SecurityError",
    );
    // A code that is not one of Better Auth's, or an inherited property name, is no name.
    expect(passkeyErrorName({ detail: "constructor" })).toBe("UnknownError");
    expect(isPasskeyCancel("TimeoutError")).toBe(true);
    expect(isPasskeyCancel("NotFoundError")).toBe(false);
  });

  it("maps every react-native-passkey code onto the same names", () => {
    const native = (error: string) => nativePasskeyErrorName({ error, message: "native detail" });
    expect(native("UserCancelled")).toBe("NotAllowedError");
    expect(native("TimedOut")).toBe("TimeoutError");
    expect(native("Interrupted")).toBe("AbortError");
    for (const c of ["NotSupported", "NoCreateOption", "NotConfigured"])
      expect(native(c)).toBe("NotSupportedError");
    expect(native("BadConfiguration")).toBe("SecurityError");
    expect(native("NoCredentials")).toBe("NotFoundError");
    expect(native("CredentialAlreadyExists")).toBe("InvalidStateError");
    for (const c of [
      "RequestFailed",
      "InvalidChallenge",
      "InvalidUserId",
      "HandlerUndefined",
      "UnknownError",
      "toString",
    ])
      expect(native(c)).toBe("UnknownError");
    expect(nativePasskeyErrorName(null)).toBe("UnknownError");
    // The phone's dismissed sheet is a cancel, exactly as a browser's.
    expect(
      passkeyFailure(dom(native("UserCancelled")), { ceremony: "sign_in", otherWay: true })
        .cancelled,
    ).toBe(true);
  });

  it("reports the ceremony, the error name and the app, and nothing else", () => {
    for (const app of PASSKEY_APPS) {
      const r = passkeyFailureReport("SecurityError", "sign_in", app);
      expect(r).toEqual({ ceremony: "sign_in", name: "SecurityError", app });
      expect(Object.keys(r).sort()).toEqual(["app", "ceremony", "name"]);
      const crumb = passkeyBreadcrumb(r);
      expect(crumb).toEqual({
        category: "passkey",
        level: "info",
        message: "passkey.client_failed",
        data: { ceremony: "sign_in", name: "SecurityError", app },
      });
    }
  });
});
