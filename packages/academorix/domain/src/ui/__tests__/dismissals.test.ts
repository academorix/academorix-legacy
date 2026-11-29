import { describe, expect, it } from "vitest";

import { addDismissal, DISMISSALS_MAX, EMPTY_DISMISSALS, validateDismissals } from "../dismissals";

describe("validateDismissals", () => {
  it("accepts the empty value and a list of ids", () => {
    expect(validateDismissals(EMPTY_DISMISSALS)).toBeNull();
    expect(validateDismissals({ v: 1, ids: ["onboarding:t1", "support-notice:g1"] })).toBeNull();
  });

  it("rejects wrong shapes", () => {
    expect(validateDismissals(null)).not.toBeNull();
    expect(validateDismissals({ v: 2, ids: [] })).not.toBeNull();
    expect(validateDismissals({ v: 1, ids: "x" })).not.toBeNull();
    expect(validateDismissals({ v: 1, ids: [""] })).not.toBeNull();
    expect(validateDismissals({ v: 1, ids: [1] })).not.toBeNull();
    expect(validateDismissals({ v: 1, ids: ["x".repeat(121)] })).not.toBeNull();
    const many = Array.from({ length: DISMISSALS_MAX + 1 }, (_, i) => `n:${i}`);
    expect(validateDismissals({ v: 1, ids: many })).not.toBeNull();
  });
});

describe("addDismissal", () => {
  it("adds once", () => {
    const a = addDismissal(EMPTY_DISMISSALS, "a");
    expect(a.ids).toEqual(["a"]);
    expect(addDismissal(a, "a")).toBe(a);
  });

  it("drops the oldest past the cap", () => {
    let v = EMPTY_DISMISSALS;
    for (let i = 0; i <= DISMISSALS_MAX; i++) v = addDismissal(v, `n:${i}`);
    expect(v.ids).toHaveLength(DISMISSALS_MAX);
    expect(v.ids[0]).toBe("n:1");
    expect(validateDismissals(v)).toBeNull();
  });
});
