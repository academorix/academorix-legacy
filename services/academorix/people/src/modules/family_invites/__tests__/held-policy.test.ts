import { describe, expect, it } from "vitest";

import { shouldHoldInvites } from "../functions/held-policy.function";

describe("shouldHoldInvites (V6)", () => {
  it("holds while the academy is in setup mode", () => {
    expect(shouldHoldInvites({ sandbox: false, setupMode: true })).toBe(true);
  });
  it("sends at once once the academy is live", () => {
    expect(shouldHoldInvites({ sandbox: false, setupMode: false })).toBe(false);
  });
  it("does not hold for a sandbox (its mail reaches staff only elsewhere)", () => {
    expect(shouldHoldInvites({ sandbox: true, setupMode: false })).toBe(false);
  });
  it("holds when the academy can't be read (fail closed)", () => {
    expect(shouldHoldInvites(undefined)).toBe(true);
    expect(shouldHoldInvites(null)).toBe(true);
  });
});
