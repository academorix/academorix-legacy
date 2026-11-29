/**
 * Purpose: the `BarcodeScanner` port: the desk's handheld QR or barcode scanner (check-in and pickup codes, kit
 *          barcodes), a keyboard-wedge or built-in device that types each code and an Enter. A listener receives every
 *          decoded code until it unsubscribes.
 * Boundary: an interface. It is not the phone's camera scanner (`expo-camera` stays for that). A code is the text the
 *           scanner sent, untrusted: a caller checks it with `scannedCodeSchema` before acting, and a pickup code is
 *           still checked (single use) by the server.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/ports/barcode-scanner.port.ts`, see NOTICE).
 */
import type { CapabilityResult } from "../types/capability-result.type";

/**
 * The handheld barcode scanner.
 *
 * @example
 * const stop = peripherals.barcodeScanner.onScan((code) => checkIn(code));
 * // later
 * stop();
 */
export interface BarcodeScanner {
  /** Whether the scanner can be listened to now; refuses with capability `scanner` otherwise. */
  probe(): Promise<CapabilityResult>;

  /** Calls `listener` with each scanned code; the returned function stops it. */
  onScan(listener: (code: string) => void): () => void;
}
