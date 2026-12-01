import { describe, expect, it } from "vitest";

import { gs1CheckDigit } from "../gs1-check-digit.function";

describe("gs1CheckDigit", () => {
  it("computes the check digit of EAN-13 and UPC-A bodies", () => {
    expect(gs1CheckDigit("400638133393")).toBe(1); // EAN-13 4006381333931
    expect(gs1CheckDigit("03600029145")).toBe(2); // UPC-A 036000291452
    expect(gs1CheckDigit("211234501250")).toBe(6);
  });
});
