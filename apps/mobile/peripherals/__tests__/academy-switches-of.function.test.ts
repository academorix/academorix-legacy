/**
 * Purpose: unit tests of `academySwitchesOf`: only a flag that is exactly `true` turns a device's academy switch on.
 * Boundary: test only.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (an Ops switch per academy per device, off by default).
 */
import { describe, expect, it } from "vitest";

import { academySwitchesOf } from "../functions/academy-switches-of.function";

describe("academySwitchesOf", () => {
  it("is every device off for no flags", () => {
    expect(academySwitchesOf({})).toEqual({
      receiptPrinter: false,
      cashDrawer: false,
      labelPrinter: false,
      barcodeScanner: false,
      cardTerminal: false,
    });
  });

  it("turns on only the devices whose flag is exactly true", () => {
    expect(
      academySwitchesOf({
        "peripherals.receiptPrinter": true,
        "peripherals.cashDrawer": "true",
        "peripherals.labelPrinter": 1,
        "peripherals.barcodeScanner": null,
        "peripherals.cardTerminal": "true",
      }),
    ).toEqual({
      receiptPrinter: true,
      cashDrawer: false,
      labelPrinter: false,
      barcodeScanner: false,
      cardTerminal: false,
    });
    expect(academySwitchesOf({ "peripherals.cardTerminal": true }).cardTerminal).toBe(true);
  });
});
