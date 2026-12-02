import { describe, expect, it } from "vitest";

import { originChanges, originOf } from "../modules/support/actions/action-origin";

describe("action origin (ACA-2446)", () => {
  it("reads only the known origin; anything else is a typed action", () => {
    expect(originOf("assistant")).toBe("assistant");
    expect(originOf(undefined)).toBeNull();
    expect(originOf(null)).toBeNull();
    expect(originOf("ASSISTANT")).toBeNull();
    expect(originOf("model")).toBeNull();
    expect(originOf(1)).toBeNull();
  });

  it("an AI-suggested action adds one internal audit line; a typed one adds none", () => {
    expect(originChanges("assistant")).toEqual([
      { field: "origin", after: "assistant", class: "internal" },
    ]);
    expect(originChanges(null)).toEqual([]);
  });
});
