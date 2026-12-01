/**
 * Purpose: `createMobilePeripherals(input)`, the phone or tablet's desk peripherals through the one factory
 *          (`createPeripherals`, platform `native`) with the native provider over this build's desk Expo modules.
 * Boundary: the academy's Ops switches are the server's answer, passed as is; the saved settings are parsed by
 *           `deviceConfigsSchema`, and anything that fails it is every device off. A device is real only when both
 *           switches are on and its driver runs on phones; otherwise its port refuses every call and no module is
 *           called. Pure wiring: the modules are handed in, so nothing here touches a device.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (an Ops switch per academy per device, off by default; one factory); root
 *                     AGENTS.md rule 5.
 */
import {
  createPeripherals,
  deviceConfigsSchema,
  type AcademySwitches,
  type Peripherals,
} from "@academorix/peripherals";

import type { DeskNativeModules } from "../types/desk-native-modules.type";
import type { DeskTerminalWiring } from "../types/desk-terminal-wiring.type";
import { nativePeripheralsProvider } from "./native-peripherals-provider.function";

/** What the phone's factory needs. */
export interface MobilePeripheralsInput {
  /** The academy's Ops switch per device, from the Member Config. */
  readonly academySwitches: AcademySwitches;
  /** This device's saved settings, unparsed (`parseSavedDevices`). */
  readonly savedDevices: unknown;
  /** This build's desk Expo modules. */
  readonly modules: DeskNativeModules;
  /** Our server and the phone's prompts for the card terminal (wave h5); without them it stays `no_driver`. */
  readonly terminal?: DeskTerminalWiring | null;
}

/**
 * The desk's peripherals on this phone or tablet.
 *
 * @example
 * const peripherals = createMobilePeripherals({ academySwitches, savedDevices, modules: loadNativeModules() });
 * peripherals.status.receiptPrinter; // "academy_off" until a Platform Operator turns the switch on
 */
export function createMobilePeripherals(input: MobilePeripheralsInput): Peripherals {
  const parsed = deviceConfigsSchema.safeParse(input.savedDevices);
  return createPeripherals({
    platform: "native",
    devices: parsed.success ? parsed.data : deviceConfigsSchema.parse({}),
    academySwitches: input.academySwitches,
    provider: nativePeripheralsProvider(input.modules, input.terminal ?? null),
  });
}
