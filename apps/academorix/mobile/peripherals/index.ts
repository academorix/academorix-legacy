/**
 * Purpose: the entry of the mobile desk hardware home (a driver home of packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs),
 *          the only file outside code may import: `createDeskPeripherals`, which builds this device's peripherals
 *          through the factory over this build's desk Expo modules, and the helpers a screen needs around it (the
 *          academy's switches from the flags, the saved settings, the raster of a drawn receipt, and the card
 *          terminal's server shape, wave h5).
 * Boundary: names each re-export and builds one thing. Screens reach the printer, the drawer and the card terminal
 *           through the ports `createDeskPeripherals` hands out, never through a driver or an Expo module (the import
 *           check's `driver-home` and `native-lookup` rules).
 * Runtime: React Native (iOS, Android, web)
 * Governing contract: ACA-2792 waves h4 and h5; h1 lint rule (ports and the factory only outside a driver home).
 */
import type { AcademySwitches, Peripherals } from "@academorix/peripherals";

import type { DeskTerminalServer } from "../modules/card-terminal/src/types/desk-terminal-server.type";
import { createMobilePeripherals } from "./functions/create-mobile-peripherals.function";
import { devicePermissions } from "./functions/device-permissions.function";
import { loadNativeModules } from "./functions/load-native-modules.function";
import { parseSavedDevices } from "./functions/parse-saved-devices.function";

export type { DeskTerminalServer } from "../modules/card-terminal/src/types/desk-terminal-server.type";
export type { StartedTerminalPayment } from "../modules/card-terminal/src/types/started-terminal-payment.type";

export { MOBILE_DESK_DEVICES_KEY } from "./constants/peripherals.constant";
export { academySwitchesOf } from "./functions/academy-switches-of.function";
export { packRaster } from "./functions/pack-raster.function";
export { withSavedDevice } from "./functions/with-saved-device.function";

/** What `createDeskPeripherals` needs. */
export interface DeskPeripheralsInput {
  /** The academy's Ops switch per device (`academySwitchesOf(useFlag)`). */
  readonly academySwitches: AcademySwitches;
  /** The JSON stored under `MOBILE_DESK_DEVICES_KEY`, or null when nothing is stored. */
  readonly saved: string | null;
  /** Our server for the card terminal (wave h5), bound to the api hooks; null leaves it `no_driver`. */
  readonly terminalServer: DeskTerminalServer | null;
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
    terminal:
      input.terminalServer === null
        ? null
        : { server: input.terminalServer, permissions: devicePermissions() },
  });
}
