import { describe, expect, it } from "vitest";

import { passwordChangeRoute, signOutOthersOf } from "../actions/password-change-rule";

/* ACA-2771: the pure rules of change password (run on the box; the endpoint: password-change.test.ts). */

describe("how the person proves it is them", () => {
  it("an account with a password types the current one", () => {
    expect(passwordChangeRoute({ hasPassword: true, currentPassword: "old secret" })).toBe(
      "verify_current",
    );
  });

  it("an account with a password and none typed is refused", () => {
    expect(passwordChangeRoute({ hasPassword: true, currentPassword: "" })).toBe(
      "current_required",
    );
    expect(passwordChangeRoute({ hasPassword: true, currentPassword: null })).toBe(
      "current_required",
    );
  });

  it("a passwordless account steps up instead (a typed value changes nothing)", () => {
    expect(passwordChangeRoute({ hasPassword: false, currentPassword: undefined })).toBe("step_up");
    expect(passwordChangeRoute({ hasPassword: false, currentPassword: "guess" })).toBe("step_up");
  });
});

describe("sign out other devices", () => {
  it("is on by default and off only when turned off", () => {
    expect(signOutOthersOf(undefined)).toBe(true);
    expect(signOutOthersOf(null)).toBe(true);
    expect(signOutOthersOf(true)).toBe(true);
    expect(signOutOthersOf(false)).toBe(false);
  });
});
