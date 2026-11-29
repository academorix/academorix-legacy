/**
 * Purpose: `MemoryBarcodeScannerDriver`, the `BarcodeScanner` driver a test scans with (`memory` platform only):
 *          `emit(code)` delivers a code to every listener as a scanner would.
 * Boundary: no device is touched. A test sets `isPresent = false` to see the probe refuse; listeners still subscribe,
 *           as they do on a real desk before the scanner is plugged in.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/drivers/memory-barcode-scanner.driver.ts`, now
 *                     `implements BarcodeScanner`, see NOTICE).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { BarcodeScanner } from "../../contracts/ports/barcode-scanner.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import { refuse } from "../functions/refuse.function";

/**
 * A barcode scanner in memory.
 *
 * @example
 * const scanner = new MemoryBarcodeScannerDriver();
 * scanner.onScan((code) => checkIn(code));
 * scanner.emit("PK-7F3Q-91");
 */
export class MemoryBarcodeScannerDriver implements BarcodeScanner {
  /** Whether the scanner answers a probe. */
  isPresent = true;

  /** The subscribed listeners. */
  private readonly listeners = new Set<(code: string) => void>();

  /** Answers while present. */
  async probe(): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Scanner, "unavailable");
    return { ok: true, data: undefined };
  }

  /** Subscribes `listener`; the returned function unsubscribes it. */
  onScan(listener: (code: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Delivers `code` to every listener, as a scan. */
  emit(code: string): void {
    for (const listener of this.listeners) listener(code);
  }
}
