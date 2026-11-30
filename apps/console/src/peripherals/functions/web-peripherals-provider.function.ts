/**
 * Purpose: `webPeripheralsProvider(keys, elect)`, the web platform's `PeripheralsProvider`: the keystroke barcode
 *          scanner and nothing else.
 * Boundary: no printer, drawer, terminal or display driver exists in the browser (PDF printing stays in
 *           `lib/printing.ts`), so those devices refuse with `no_driver` or `wrong_platform`. `createPeripherals` calls
 *           it only for a scanner whose academy and desk switches are both on.
 * Runtime: browser (node in tests)
 * Governing contract: ACA-2792 wave h3 (nothing in the web console beyond PDF printing and the keystroke-timing
 *                     scanner); h1 `PeripheralsProvider`.
 */
import type { PeripheralsProvider } from "@academorix/peripherals";

import type { LeaderElection } from "../coordinator";
import { KeystrokeBarcodeScannerDriver } from "../drivers/keystroke-barcode-scanner.driver";
import type { WebKeySource } from "../types/web-key-source.type";

/**
 * The browser's drivers.
 *
 * @example
 * createPeripherals({ platform: "web", devices, academySwitches, provider: webPeripheralsProvider(keys, elect) });
 */
export function webPeripheralsProvider(
  keys: WebKeySource,
  elect: () => LeaderElection,
): PeripheralsProvider {
  return {
    platform: "web",
    barcodeScanner: (config) => new KeystrokeBarcodeScannerDriver(config, keys, elect),
  };
}
