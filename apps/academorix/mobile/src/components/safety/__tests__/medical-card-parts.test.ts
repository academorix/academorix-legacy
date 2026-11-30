import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { EMPTY_STATE_PARTS, medicalCardParts } from "../medical-card-parts";

describe("medical card parts (D6, ACA-2107)", () => {
  it("a held-back card never shows the parts whose empty state says none / not recorded", () => {
    const parts = medicalCardParts(true);
    for (const p of EMPTY_STATE_PARTS) expect(parts).not.toContain(p);
    expect(parts).toEqual(["allergies", "heldBack", "contacts"]);
  });

  it("the whole card shows every part and no held-back line", () => {
    expect(medicalCardParts(false)).toEqual([
      "allergies",
      "conditions",
      "medication",
      "contacts",
      "bloodType",
    ]);
  });

  it("the view renders the none / not recorded strings only inside those parts", () => {
    const src = readFileSync(join(__dirname, "..", "medical-card-view.tsx"), "utf8");
    // Every empty-state string sits after the matching `parts.has(...)` gate and before the next one.
    const gates = [...src.matchAll(/parts\.has\("(\w+)"\)/g)].map((m) => ({
      part: m[1]!,
      at: m.index!,
    }));
    for (const key of ["medicalCardView.noneRecorded", "medicalCardView.notRecorded"]) {
      for (const m of src.matchAll(new RegExp(key.replace(".", "\\."), "g"))) {
        const gate = gates.filter((g) => g.at < m.index!).at(-1);
        expect(
          gate && EMPTY_STATE_PARTS.includes(gate.part as never),
          `${key} outside its gate`,
        ).toBe(true);
      }
    }
  });
});
