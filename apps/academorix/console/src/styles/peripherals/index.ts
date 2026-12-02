/**
 * Purpose: the entry of the console's desk hardware home (ACA-2792 wave h3), the only file outside code may import:
 *          `createDeskPeripherals`, which builds this tab's peripherals through the factory over the window's
 *          keystrokes, the device owner election and this browser's saved settings.
 * Boundary: loaded lazily (`lib/desk-scanner.ts` imports it only after the academy's scanner switch is on), so the
 *           console's first load carries none of it. Screens reach the scanner through the `BarcodeScanner` port it
 *           hands out, never through the driver (packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs).
 * Runtime: browser
 * Governing contract: ACA-2792 wave h3; h1 lint rule (ports and the factory only outside a driver home).
 */
import type { AcademySwitches, Peripherals } from "@academorix/peripherals";

import { createConsolePeripherals } from "./functions/create-console-peripherals.function";
import { electDeviceOwner } from "./functions/elect-device-owner.function";
import { readDeskDevices, type DeskStorage } from "./functions/read-desk-devices.function";
import { windowKeySource } from "./functions/window-key-source.function";

export type { DeskStorage } from "./functions/read-desk-devices.function";

/** What `createDeskPeripherals` needs. */
export interface DeskPeripheralsInput {
  /** `web` in a browser, `desktop` inside either desktop shell. */
  readonly platform: "web" | "desktop";
  /** The academy's Ops switch per device, from the Member Config. */
  readonly academySwitches: AcademySwitches;
  /** Where this browser keeps its desk settings; undefined when storage is blocked. */
  readonly storage: DeskStorage | undefined;
}

/**
 * This tab's desk peripherals.
 *
 * @example
 * const peripherals = createDeskPeripherals({ platform: "web", academySwitches, storage: localStorage });
 * const stop = peripherals.barcodeScanner.onScan(handleScan);
 */
export function createDeskPeripherals(input: DeskPeripheralsInput): Peripherals {
  return createConsolePeripherals({
    platform: input.platform,
    academySwitches: input.academySwitches,
    savedDevices: readDeskDevices(input.storage),
    keys: windowKeySource(window),
    elect: () => electDeviceOwner(window),
  });
}
