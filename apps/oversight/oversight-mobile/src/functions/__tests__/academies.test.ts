import { describe, expect, it } from "vitest";

import { academiesOf, filterAcademies } from "../academies.function";
import type { BranchPin } from "../map-view.function";

const pin = (academyId: string, branchId: string, en: string, ar: string): BranchPin => ({
  kind: "branch",
  id: `branch:${branchId}`,
  branchId,
  academy: { id: academyId, name: { en, ar } },
  name: { en: branchId },
  at: [55, 25],
  band: "meets",
  score: 80,
  licence: "licensed",
});

describe("academies of the map", () => {
  const pins = [
    pin("a", "a1", "Al Noor Football", "أكاديمية النور"),
    pin("b", "b1", "Zayed Swim", "زايد للسباحة"),
    pin("a", "a2", "Al Noor Football", "أكاديمية النور"),
  ];

  it("groups the branches under their academy, in the order they came", () => {
    const items = academiesOf(pins);
    expect(items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(items[0]!.branches.map((b) => b.branchId)).toEqual(["a1", "a2"]);
  });

  it("finds an academy by its name in any language, case and accent blind", () => {
    const items = academiesOf(pins);
    expect(filterAcademies(items, "noor").map((i) => i.id)).toEqual(["a"]);
    expect(filterAcademies(items, "سباحة").map((i) => i.id)).toEqual(["b"]);
    expect(filterAcademies(items, "  ").length).toBe(2);
  });
});
