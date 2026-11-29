import { describe, expectTypeOf, it } from "vitest";

import type { MemoryBarcodeScannerDriver } from "../../../core/drivers/memory-barcode-scanner.driver";
import type { OffBarcodeScannerDriver } from "../../../core/drivers/off-barcode-scanner.driver";
import type { CapabilityResult } from "../../types/capability-result.type";
import type { BarcodeScanner } from "../barcode-scanner.port";

describe("BarcodeScanner", () => {
  it("types its calls, and its drivers implement it", () => {
    expectTypeOf<BarcodeScanner["probe"]>().returns.toEqualTypeOf<Promise<CapabilityResult>>();
    expectTypeOf<BarcodeScanner["onScan"]>().parameter(0).toEqualTypeOf<(code: string) => void>();
    expectTypeOf<BarcodeScanner["onScan"]>().returns.toEqualTypeOf<() => void>();
    expectTypeOf<MemoryBarcodeScannerDriver>().toMatchTypeOf<BarcodeScanner>();
    expectTypeOf<OffBarcodeScannerDriver>().toMatchTypeOf<BarcodeScanner>();
  });
});
