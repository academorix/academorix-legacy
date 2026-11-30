import { describe, expect, it } from "vitest";

import { PICTOGRAMS } from "../../../brand/src/core/pictograms";
import { SPORTS, sport } from "../index";

describe("sport pictograms", () => {
  it("every sport card names a pictogram the brand package draws", () => {
    for (const key of Object.keys(SPORTS)) {
      expect(sport(key).card.pictogram in PICTOGRAMS, key).toBe(true);
    }
  });

  it("volleyball, handball and padel have their own", () => {
    for (const key of ["volleyball", "handball", "padel"]) {
      expect(sport(key).card.pictogram).toBe(`sport-${key}`);
    }
  });
});
