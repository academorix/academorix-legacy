import { describe, expect, it } from "vitest";

import { scannedCodeSchema } from "../scanned-code.schema";

describe("scannedCodeSchema", () => {
  it("takes pickup codes, barcodes, GS1 strings and QR text in any script", () => {
    for (const code of ["PK-7F3Q-91", "4006381333931", "]C10109501101530003\u001d10LOT", "مرحبا"])
      expect(scannedCodeSchema.parse(code)).toBe(code);
  });

  it("refuses an empty scan, an oversize scan and control characters", () => {
    expect(scannedCodeSchema.safeParse("").success).toBe(false);
    expect(scannedCodeSchema.safeParse("x".repeat(513)).success).toBe(false);
    expect(scannedCodeSchema.safeParse("PK\u001b[2J").success).toBe(false);
    expect(scannedCodeSchema.safeParse("PK\r\n").success).toBe(false);
  });
});
