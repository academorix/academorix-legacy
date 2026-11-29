// Academorix file contract:
// Purpose: the desk hardware's fixed values in Electron main: the raw printing ports a network printer may use, the
//          printer and config timeouts, how long the academy's switches are trusted, the desk settings file and the
//          Ops switch (a flag) of each desktop device.
// Boundary: data only. The flag keys are the catalogue's (`packages/academorix/api/src/flags.ts`); a test reads that
//           file and fails when one is missing there.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (Ops switch per academy per device, off by default); README "Desk hardware".

import type { DeviceKey } from "@academorix/peripherals";

/**
 * The raw printing ports a network printer is reached on: 9100 (JetDirect), and 9101 to 9103 on a multi-port print
 * server. Any other port is refused, so a desk setting can never make main talk to another service on the network.
 */
export const RAW_PRINT_PORTS: readonly number[] = Object.freeze([9100, 9101, 9102, 9103]);

/** How long a network printer has to take a job, in milliseconds (Stackra's `TIMEOUT`). */
export const PRINTER_TIMEOUT_MS = 5000;

/** How long main waits for the academy's config (`GET /me/config`), in milliseconds. */
export const CONFIG_TIMEOUT_MS = 5000;

/**
 * How long the academy's switches are trusted before main asks again, in milliseconds: a switch turned off in Ops
 * reaches a desk within this time, and at once after a sign-out (no token: every device is off).
 */
export const SWITCHES_TTL_MS = 15_000;

/** The desk's own device settings, in the app's data folder (never web storage). */
export const DEVICES_FILE = "peripherals.json";

/** One desktop device and the flag that is its academy's Ops switch. */
export interface PeripheralSwitch {
  readonly device: DeviceKey;
  readonly flag: string;
}

/** The Ops switch of each device the desktop drives (tenant-overridable flags, off everywhere until Ops turns one on). */
export const PERIPHERAL_SWITCHES: readonly PeripheralSwitch[] = Object.freeze([
  { device: "barcodeScanner", flag: "peripherals.barcodeScanner" },
  { device: "receiptPrinter", flag: "peripherals.receiptPrinter" },
  { device: "cashDrawer", flag: "peripherals.cashDrawer" },
  { device: "labelPrinter", flag: "peripherals.labelPrinter" },
]);
