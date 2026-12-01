import { describe, expect, it } from "vitest";

import { barcodeScannerConfigSchema } from "../barcode-scanner-config.schema";

describe("barcodeScannerConfigSchema", () => {
  it("is off by default with a 50 ms key gap", () => {
    expect(barcodeScannerConfigSchema.parse({})).toMatchObject({ enabled: false, keyGapMs: 50 });
  });

  it("bounds the key gap and the code lengths", () => {
    expect(barcodeScannerConfigSchema.safeParse({ keyGapMs: 5 }).success).toBe(false);
    expect(barcodeScannerConfigSchema.safeParse({ keyGapMs: 500 }).success).toBe(false);
    expect(barcodeScannerConfigSchema.safeParse({ keyGapMs: 12.5 }).success).toBe(false);
    expect(barcodeScannerConfigSchema.safeParse({ maxLength: 513 }).success).toBe(false);
    expect(barcodeScannerConfigSchema.safeParse({ minLength: 10, maxLength: 8 }).success).toBe(
      false,
    );
  });
});
