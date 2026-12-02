import { describe, expect, it } from "vitest";

import { groupOptions, matchesQuery, type PickerOption } from "../types";

/* The picker rules that moved with the enum picker (ACA-2653 R1). */
const option = (id: string, label: string, extra: Partial<PickerOption> = {}): PickerOption => ({
  id,
  label,
  ...extra,
});

describe("groupOptions", () => {
  it("keeps the order groups first appear in, with ungrouped options first and options in their order", () => {
    const groups = groupOptions([
      option("a", "A"),
      option("b", "B", { group: "North" }),
      option("c", "C", { group: "South" }),
      option("d", "D", { group: "North" }),
      option("e", "E"),
    ]);
    expect(groups.map((g) => [g.title, g.items.map((o) => o.id)])).toEqual([
      [null, ["a", "e"]],
      ["North", ["b", "d"]],
      ["South", ["c"]],
    ]);
  });

  it("answers no groups for no options", () => {
    expect(groupOptions([])).toEqual([]);
  });
});

describe("matchesQuery", () => {
  it("matches label, description and text value without case or accents", () => {
    expect(matchesQuery(option("a", "Café Ünit"), "cafe unit")).toBe(true);
    expect(matchesQuery(option("a", "A", { description: "Northern pitch" }), "NORTH")).toBe(true);
    expect(matchesQuery(option("a", "A", { textValue: "kids" }), "adult")).toBe(false);
    expect(matchesQuery(option("a", "A"), "   ")).toBe(true);
  });
});
