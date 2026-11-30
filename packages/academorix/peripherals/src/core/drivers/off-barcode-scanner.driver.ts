/**
 * Purpose: `OffBarcodeScannerDriver`, the `BarcodeScanner` of a desk whose scanner is switched off, not available on
 *          this platform, or has no driver here yet: the probe refuses with `unavailable` (capability `scanner`) and no
 *          listener ever hears a code.
 * Boundary: no device is touched and no listener is kept; `onScan` answers a stop function that does nothing.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { BarcodeScanner } from "../../contracts/ports/barcode-scanner.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import { refuse } from "../functions/refuse.function";

/** The stop function of a listener that was never kept. */
const NOTHING_TO_STOP = (): void => undefined;

/**
 * A scanner that is off.
 *
 * @example
 * const stop = new OffBarcodeScannerDriver().onScan(handle); // handle is never called
 */
export class OffBarcodeScannerDriver implements BarcodeScanner {
  /** Refuses. */
  async probe(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Scanner, "unavailable");
  }

  /** Keeps no listener. */
  onScan(): () => void {
    return NOTHING_TO_STOP;
  }
}
