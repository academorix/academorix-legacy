import { describe, expect, it } from "vitest";

import { barcodeScannerConfigSchema } from "../../schemas/barcode-scanner-config.schema";
import { cardTerminalConfigSchema } from "../../schemas/card-terminal-config.schema";
import { cashDrawerConfigSchema } from "../../schemas/cash-drawer-config.schema";
import { customerDisplayConfigSchema } from "../../schemas/customer-display-config.schema";
import { labelPrinterConfigSchema } from "../../schemas/label-printer-config.schema";
import { receiptPrinterConfigSchema } from "../../schemas/receipt-printer-config.schema";
import type { DeviceDriver } from "../../types/device-driver.type";
import { DRIVER_PLATFORMS } from "../driver-platforms.constant";

/** Every driver name each device schema accepts. */
const DRIVERS = [
  ...receiptPrinterConfigSchema.shape.driver.unwrap().options,
  ...labelPrinterConfigSchema.shape.driver.unwrap().options,
  ...cashDrawerConfigSchema.shape.driver.unwrap().options,
  ...barcodeScannerConfigSchema.shape.driver.unwrap().options,
  ...cardTerminalConfigSchema.shape.driver.unwrap().options,
  ...customerDisplayConfigSchema.shape.driver.unwrap().options,
];

describe("DRIVER_PLATFORMS", () => {
  it("places every driver a device can pick, and only those", () => {
    expect(Object.keys(DRIVER_PLATFORMS).sort()).toEqual([...new Set(DRIVERS)].sort());
    expect(Object.isFrozen(DRIVER_PLATFORMS)).toBe(true);
  });

  it("runs the memory drivers on the memory platform only", () => {
    expect(DRIVER_PLATFORMS.memory).toEqual(["memory"]);
  });

  it("allows nothing in the web console but the keystroke scanner", () => {
    const web = Object.entries(DRIVER_PLATFORMS)
      .filter(([, platforms]) => platforms.includes("web"))
      .map(([driver]) => driver);
    expect(web).toEqual(["keystroke"]);
  });

  it("keeps the Electron main drivers on the desktop and the Expo modules on phones", () => {
    const desktop: readonly DeviceDriver[] = ["escpos", "zpl", "hid", "channel"];
    const native: readonly DeviceDriver[] = [
      "epson",
      "star",
      "sunmi",
      "pax",
      "stripe_terminal",
      "external",
    ];
    for (const driver of desktop) expect(DRIVER_PLATFORMS[driver]).toEqual(["desktop"]);
    for (const driver of native) expect(DRIVER_PLATFORMS[driver]).toEqual(["native"]);
  });
});
