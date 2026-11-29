/**
 * Purpose: `CreatePeripheralsInput`, what `createPeripherals` needs: the platform, this desk's parsed settings, the
 *          academy's Ops switches from the server, and this platform's provider (null where none exists yet).
 * Boundary: a type only. No tenant or scope id: the academy's switches already come from the session's academy.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; root AGENTS.md rules 5 and 10.
 */
import type { AcademySwitches } from "./academy-switches.type";
import type { DeviceConfigs } from "./device-configs.type";
import type { PeripheralsPlatform } from "./peripherals-platform.type";
import type { PeripheralsProvider } from "./peripherals-provider.type";

/** The factory's input. */
export interface CreatePeripheralsInput {
  /** Where the app runs. */
  readonly platform: PeripheralsPlatform;
  /** This desk's settings, parsed by `deviceConfigsSchema`. */
  readonly devices: DeviceConfigs;
  /** The academy's Ops switches, as the server answered. */
  readonly academySwitches: AcademySwitches;
  /** This platform's drivers; null when the platform has none (or for `memory`). */
  readonly provider: PeripheralsProvider | null;
}
