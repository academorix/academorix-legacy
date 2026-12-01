import { describe, expect, it } from "vitest";

import { LabelFormat } from "../label-format.enum";

describe("LabelFormat", () => {
  it("is zpl or raster, frozen", () => {
    expect(Object.values(LabelFormat)).toEqual(["zpl", "raster"]);
    expect(Object.isFrozen(LabelFormat)).toBe(true);
  });
});
