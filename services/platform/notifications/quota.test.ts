import { describe, expect, it } from "vitest";
import { overQuota } from "./quota";

describe("managed quota", () => {
  it("blocks at the plan's limit, not before", () => {
    expect(overQuota(999, 1000)).toBe(false);
    expect(overQuota(1000, 1000)).toBe(true);
  });

  it("an unlimited plan never blocks", () => {
    expect(overQuota(1_000_000, null)).toBe(false);
  });
});
