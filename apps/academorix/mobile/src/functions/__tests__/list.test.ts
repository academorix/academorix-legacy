import { describe, expect, it } from "vitest";

import { groupedCellClass } from "../list.function";

describe("groupedCellClass", () => {
  it("rounds and closes the first and last rows only", () => {
    expect(groupedCellClass(0, 3)).toContain("rounded-t-md border-t");
    expect(groupedCellClass(0, 3)).not.toMatch(/\bborder-b\b/); // not "border-border"
    expect(groupedCellClass(1, 3)).not.toMatch(/rounded|\bborder-[tb]\b/);
    expect(groupedCellClass(2, 3)).toContain("rounded-b-md border-b");
  });
  it("closes a single row on every side", () => {
    expect(groupedCellClass(0, 1)).toContain("rounded-t-md border-t rounded-b-md border-b");
  });
});
