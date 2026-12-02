import { describe, expect, it } from "vitest";

import { formatRegion } from "../format-region";

describe("formatRegion", () => {
  it("an English UI takes the region of the browser's first English entry", () => {
    expect(formatRegion("en", ["en-GB", "en-US"])).toBe("GB");
    expect(formatRegion("en", ["fr-FR", "en-au"])).toBe("AU");
    expect(formatRegion("en", ["en_GB"])).toBe("GB");
  });

  it("no English entry with a region leaves the language's own default", () => {
    expect(formatRegion("en", ["en"])).toBe(null);
    expect(formatRegion("en", ["fr-FR", "de-DE"])).toBe(null);
    expect(formatRegion("en", [])).toBe(null);
  });

  it("other languages keep their tag (a region could change their calendar)", () => {
    expect(formatRegion("ar", ["ar-SA", "en-GB"])).toBe(null);
    expect(formatRegion("ru", ["ru-RU"])).toBe(null);
  });

  it("a UI tag that already names a region keeps it", () => {
    expect(formatRegion("en-XA", ["en-GB"])).toBe(null);
  });
});
