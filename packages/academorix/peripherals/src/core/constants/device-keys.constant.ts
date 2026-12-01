/**
 * Purpose: `DEVICE_KEYS`, the six desk devices in the issue's order: QR scanner and receipt printer first, then card
 *          terminal and cash drawer, then labels, then the customer display.
 * Boundary: frozen data; the order settings screens list the devices in.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (order).
 */
import type { DeviceKey } from "../types/device-key.type";

/** The devices, in order. */
export const DEVICE_KEYS: readonly DeviceKey[] = Object.freeze([
  "barcodeScanner",
  "receiptPrinter",
  "cardTerminal",
  "cashDrawer",
  "labelPrinter",
  "customerDisplay",
]);
