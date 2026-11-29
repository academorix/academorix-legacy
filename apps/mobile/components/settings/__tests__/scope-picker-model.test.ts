import { describe, expect, it } from "vitest";

import { groupScopeOptions, isScopeSelected, scopeRowLabel } from "../scope-picker-model";

const o = (
  id: string | null,
  label: string,
  levelLabel: string | null,
  context: string | null = null,
) => ({
  id,
  label,
  levelLabel,
  context,
});

describe("scope picker model (F16)", () => {
  it("groups consecutive options by the tenant's level word, keeping the session's order", () => {
    const groups = groupScopeOptions([
      o(null, "All", null),
      o("s1", "Dubai", "Branch"),
      o("s2", "Abu Dhabi", "Branch"),
      o("s3", "U12 Girls", "Team", "Dubai"),
    ]);
    expect(groups.map((g) => g.title)).toEqual([null, "Branch", "Team"]);
    expect(groups[1]?.items.map((i) => i.id)).toEqual(["s1", "s2"]);
  });

  it("starts a new group when a level word comes back after another", () => {
    const groups = groupScopeOptions([
      o("a", "A", "Team"),
      o("b", "B", "Branch"),
      o("c", "C", "Team"),
    ]);
    expect(groups.map((g) => g.title)).toEqual(["Team", "Branch", "Team"]);
  });

  it("an empty list is no groups; a list of one is one group of one", () => {
    expect(groupScopeOptions([])).toEqual([]);
    const one = groupScopeOptions([o(null, "All", null)]);
    expect(one).toHaveLength(1);
    expect(one[0]?.items).toHaveLength(1);
  });

  it("marks the active scope, or the All option when there is none", () => {
    expect(isScopeSelected({ id: "s1" }, "s1")).toBe(true);
    expect(isScopeSelected({ id: "s2" }, "s1")).toBe(false);
    expect(isScopeSelected({ id: null }, null)).toBe(true);
    expect(isScopeSelected({ id: "s1" }, null)).toBe(false);
  });

  it("says the selected state in words, with the context", () => {
    expect(scopeRowLabel(o("s3", "U12 Girls", "Team", "Dubai"), true, "selected")).toBe(
      "U12 Girls, Dubai, selected",
    );
    expect(scopeRowLabel(o("s1", "Dubai", "Branch"), false, "selected")).toBe("Dubai");
  });
});
