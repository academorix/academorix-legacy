import { describe, expect, it } from "vitest";

import type { BarcodeScanner } from "../../../contracts/ports/barcode-scanner.port";
import { OffBarcodeScannerDriver } from "../off-barcode-scanner.driver";

describe("OffBarcodeScannerDriver", () => {
  it("refuses its probe and keeps no listener", async () => {
    const scanner: BarcodeScanner = new OffBarcodeScannerDriver();
    expect(await scanner.probe()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "scanner" },
    });
    const stop = scanner.onScan(() => {
      throw new Error("an off scanner never delivers a code");
    });
    expect(stop()).toBeUndefined();
  });
});
