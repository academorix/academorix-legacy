import { describe, expect, it } from "vitest";

import { previewChildName } from "./preview-model";

describe("previewChildName (F44)", () => {
  it("never joins a child's name to a safeguarding row", () => {
    expect(previewChildName("safeguarding", "Sara")).toBeNull();
  });

  it("keeps the recipient's own child's first name on other rows", () => {
    expect(previewChildName("schedule", "Sara")).toBe("Sara");
    expect(previewChildName("payments", "Sara")).toBe("Sara");
  });

  it("has nothing to show without a name", () => {
    expect(previewChildName("schedule", null)).toBeNull();
    expect(previewChildName("schedule", undefined)).toBeNull();
    expect(previewChildName("schedule", "")).toBeNull();
  });
});
