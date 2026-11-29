/**
 * Purpose: `academySwitchesOf(flags)`, the academy's Ops switch per device from the Member Config's capability flags
 *          (`peripherals.receiptPrinter`, `.cashDrawer`, `.labelPrinter`, `.barcodeScanner`).
 * Boundary: pure. Only a flag that reads exactly `true` turns a device's academy switch on; anything else (missing,
 *           false, not a boolean) is off. Devices with no flag (the card terminal, the customer display) are left out,
 *           which the factory reads as off. The app never computes a switch: it passes the server's answer (root
 *           AGENTS.md rule 5).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (an Ops switch per academy per device, off by default).
 */
import type { AcademySwitches } from "@academorix/peripherals";

/**
 * The academy's switches.
 *
 * @example
 * academySwitchesOf({ "peripherals.receiptPrinter": true }); // { receiptPrinter: true, cashDrawer: false, labelPrinter: false, barcodeScanner: false }
 */
export function academySwitchesOf(flags: Readonly<Record<string, unknown>>): AcademySwitches {
  return Object.freeze({
    receiptPrinter: flags["peripherals.receiptPrinter"] === true,
    cashDrawer: flags["peripherals.cashDrawer"] === true,
    labelPrinter: flags["peripherals.labelPrinter"] === true,
    barcodeScanner: flags["peripherals.barcodeScanner"] === true,
  });
}
