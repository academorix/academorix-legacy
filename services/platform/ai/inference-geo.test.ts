import { describe, expect, it } from "vitest";

import { inferenceGeoFrom } from "./inference-geo";

describe("Claude API inference location (owner decision: US)", () => {
  it("is us unless the operator sets global; anything else falls back to us", () => {
    expect(inferenceGeoFrom("us")).toBe("us");
    expect(inferenceGeoFrom("global")).toBe("global");
    expect(inferenceGeoFrom(" global ")).toBe("global");
    for (const v of ["", null, undefined, "eu", "EU", "uae"])
      expect(inferenceGeoFrom(v)).toBe("us");
  });
});
