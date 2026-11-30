/**
 * Purpose: `createConsolePeripherals(input)`, the console's desk peripherals through the one factory
 *          (`createPeripherals`): on the web the keystroke scanner (the only browser driver); in the desktop app no
 *          renderer driver at all (the desktop's devices live in Electron main behind its bridge).
 * Boundary: the academy's Ops switches are the server's answer, passed as is; the saved settings are parsed by
 *           `deviceConfigsSchema` and anything that fails it is every device off. A device is real only when both
 *           switches are on and its driver runs here; otherwise its port refuses every call. Pure wiring: keys and the
 *           election are handed in, so nothing here touches the window.
 * Runtime: browser (node in tests)
 * Governing contract: ACA-2792 wave h3 (an Ops switch per academy per device, off by default; one factory; no driver in
 *                     the web console beyond the keystroke scanner); root AGENTS.md rule 5.
 */
import {
  createPeripherals,
  deviceConfigsSchema,
  type AcademySwitches,
  type Peripherals,
} from "@academorix/peripherals";

import type { LeaderElection } from "../coordinator";
import type { WebKeySource } from "../types/web-key-source.type";
import { webPeripheralsProvider } from "./web-peripherals-provider.function";

/** What the console's factory needs. */
export interface ConsolePeripheralsInput {
  /** `web` in a browser, `desktop` inside either desktop shell. */
  readonly platform: "web" | "desktop";
  /** The academy's Ops switch per device, from the Member Config. */
  readonly academySwitches: AcademySwitches;
  /** This browser's saved settings, unparsed (`readDeskDevices`). */
  readonly savedDevices: unknown;
  /** This tab's keystrokes. */
  readonly keys: WebKeySource;
  /** Joins the device owner election. */
  readonly elect: () => LeaderElection;
}

/**
 * The desk's peripherals for this tab.
 *
 * @example
 * const peripherals = createConsolePeripherals({ platform: "web", academySwitches, savedDevices, keys, elect });
 * peripherals.status.barcodeScanner; // "academy_off" until a Platform Operator turns the switch on
 */
export function createConsolePeripherals(input: ConsolePeripheralsInput): Peripherals {
  const parsed = deviceConfigsSchema.safeParse(input.savedDevices);
  const devices = parsed.success ? parsed.data : deviceConfigsSchema.parse({});
  return createPeripherals({
    platform: input.platform,
    devices,
    academySwitches: input.academySwitches,
    provider: input.platform === "web" ? webPeripheralsProvider(input.keys, input.elect) : null,
  });
}
