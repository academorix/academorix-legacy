// Academorix file contract:
// Purpose: the academy's Ops switch per desktop device, read from the server's member config (`GET /me/config`,
//          `flags.values`): a device is on only when its flag is exactly `true`.
// Boundary: pure; anything missing, of another type or malformed is off. Reads the four peripheral flags only.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (Ops switch per academy per device, off by default); services/platform/config README.

import type { AcademySwitches, DeviceKey } from "@academorix/peripherals";

import { PERIPHERAL_SWITCHES } from "../constants/peripherals.constant.ts";

const isRecord = (value: unknown): value is object => typeof value === "object" && value !== null;

/**
 * The switches in `body` (the member config's JSON).
 *
 * @example
 * academySwitchesOf({ flags: { values: { "peripherals.receiptPrinter": true } } }); // { receiptPrinter: true, cashDrawer: false, ... }
 */
export function academySwitchesOf(body: unknown): AcademySwitches {
  const flags: unknown = isRecord(body) ? Reflect.get(body, "flags") : null;
  const values: unknown = isRecord(flags) ? Reflect.get(flags, "values") : null;
  const switches: Partial<Record<DeviceKey, boolean>> = {};
  for (const { device, flag } of PERIPHERAL_SWITCHES)
    switches[device] = isRecord(values) && Reflect.get(values, flag) === true;
  return Object.freeze(switches);
}
