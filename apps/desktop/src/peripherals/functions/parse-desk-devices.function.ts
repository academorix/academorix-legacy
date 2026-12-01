// Academorix file contract:
// Purpose: checks a desk's device settings for the desktop: `deviceConfigsSchema` (@academorix/peripherals), and an
//          enabled ESC/POS or ZPL printer must have an address main may use (a raw printing port, a printer device or a
//          printer share).
// Boundary: pure; answers the parsed settings or null. Turning a device on here is never enough on its own: the
//           academy's Ops switch must be on too (createPeripherals).
// Runtime: Electron main process.
// Governing contract: ACA-2792 (HIGH: renderer content never reaches more than the printer); README "Desk hardware".

import { deviceConfigsSchema, type DeviceConfigs } from "@academorix/peripherals";

import { desktopPrinterConfigSchema } from "../schemas/desktop-printer-config.schema.ts";

/** Whether an enabled network or device printer has an address main may use. */
function printerUsable(config: { enabled: boolean; driver: string; address: string }): boolean {
  if (!config.enabled || (config.driver !== "escpos" && config.driver !== "zpl")) return true;
  return desktopPrinterConfigSchema.safeParse(config).success;
}

/**
 * The desk settings in `input`, or null.
 *
 * @example
 * parseDeskDevices({}); // every device off
 * parseDeskDevices({ receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.21:22" } }); // null
 */
export function parseDeskDevices(input: unknown): DeviceConfigs | null {
  const parsed = deviceConfigsSchema.safeParse(input);
  if (!parsed.success) return null;
  const devices = parsed.data;
  if (!printerUsable(devices.receiptPrinter) || !printerUsable(devices.labelPrinter)) return null;
  return devices;
}

/**
 * Every device off: what a desk starts with, and what a missing or unreadable settings file means.
 *
 * @example
 * deskDevicesOff().receiptPrinter.enabled; // false
 */
export function deskDevicesOff(): DeviceConfigs {
  return deviceConfigsSchema.parse({});
}
