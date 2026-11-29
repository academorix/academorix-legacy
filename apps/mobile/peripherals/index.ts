/**
 * Purpose: the entry of the mobile desk hardware home (a driver home of tools/scripts/check-peripherals-imports.mjs),
 *          the only file outside code may import: `createDeskPeripherals`, which builds this device's peripherals
 *          through the factory over this build's desk Expo modules, and the helpers a screen needs around it (the
 *          academy's switches from the flags, the saved settings, the raster of a drawn receipt).
 * Boundary: names each re-export and builds one thing. Screens reach the printer and the drawer through the ports
 *           `createDeskPeripherals` hands out, never through a driver or an Expo module (the import check's
 *           `driver-home` and `native-lookup` rules).
 * Runtime: React Native (iOS, Android, web)
 * Governing contract: ACA-2792 wave h4; h1 lint rule (ports and the factory only outside a driver home).
 */
import type { AcademySwitches, Peripherals } from "@academorix/peripherals";

import { createMobilePeripherals } from "./functions/create-mobile-peripherals.function";
import { loadNativeModules } from "./functions/load-native-modules.function";
import { parseSavedDevices } from "./functions/parse-saved-devices.function";

export { MOBILE_DESK_DEVICES_KEY } from "./constants/peripherals.constant";
export { academySwitchesOf } from "./functions/academy-switches-of.function";
export { packRaster } from "./functions/pack-raster.function";

/** What `createDeskPeripherals` needs. */
export interface DeskPeripheralsInput {
  /** The academy's Ops switch per device (`academySwitchesOf(useFlag)`). */
  readonly academySwitches: AcademySwitches;
  /** The JSON stored under `MOBILE_DESK_DEVICES_KEY`, or null when nothing is stored. */
  readonly saved: string | null;
}

/**
 * This device's desk peripherals.
 *
 * @example
 * const peripherals = createDeskPeripherals({ academySwitches, saved });
 * const printed = await peripherals.receiptPrinter.print(receipt); // refuses unless both switches are on
 */
export function createDeskPeripherals(input: DeskPeripheralsInput): Peripherals {
  return createMobilePeripherals({
    academySwitches: input.academySwitches,
    savedDevices: parseSavedDevices(input.saved),
    modules: loadNativeModules(),
  });
}
