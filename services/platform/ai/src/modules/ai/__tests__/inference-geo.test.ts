import { describe, expect, it } from "vitest";

import { inferenceGeoFrom } from "../functions/inference-geo.function";

describe("Claude API inference location (owner decision: US)", () => {
  it("is us unless the operator sets global with the revised assessment acknowledged", () => {
    expect(inferenceGeoFrom("us")).toBe("us");
    expect(inferenceGeoFrom("global", true)).toBe("global");
    expect(inferenceGeoFrom(" global ", true)).toBe("global");
    for (const v of ["", null, undefined, "eu", "EU", "uae"])
      expect(inferenceGeoFrom(v, true)).toBe("us");
  });

  it("global without the assessment acknowledgement stays us (review F12, DPIA condition 2)", () => {
    expect(inferenceGeoFrom("global")).toBe("us");
    expect(inferenceGeoFrom("global", false)).toBe("us");
  });
});
