import { describe, expect, it } from "vitest";

import { journeyScope } from "../onboarding-scope";

describe("journeyScope", () => {
  it("is one academy times one user", () => {
    expect(journeyScope("ten_a", "usr_b")).toBe("ten_a.usr_b");
  });

  it("is null until both are known, so nothing is cached under a half scope", () => {
    expect(journeyScope(null, "usr_b")).toBeNull();
    expect(journeyScope("ten_a", undefined)).toBeNull();
    expect(journeyScope(undefined, undefined)).toBeNull();
    expect(journeyScope("", "usr_b")).toBeNull();
    expect(journeyScope("ten_a", "")).toBeNull();
  });

  it("keeps two academies of one user apart", () => {
    expect(journeyScope("ten_a", "usr_b")).not.toBe(journeyScope("ten_c", "usr_b"));
  });
});
