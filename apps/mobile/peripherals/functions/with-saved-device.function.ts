/**
 * Purpose: `withSavedDevice(saved, device, config)`, this device's saved desk settings (the JSON under
 *          `MOBILE_DESK_DEVICES_KEY`) with one device's setting replaced, as JSON to store again: how the Tap to Pay
 *          set-up turns this phone's card terminal on (`{ enabled: true, driver: "stripe_terminal" }`) or off.
 * Boundary: pure. Anything stored that fails `deviceConfigsSchema` (or is not JSON) is read as every device off, so a
 *           broken setting is never kept alongside the new one; the result always passes the schema (a config that
 *           fails its device's schema throws, a programming error). Device-local only: the academy's Ops switches are
 *           never stored here.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 waves h4 and h5 (an Ops switch per academy per device, off by default; the device's own
 *                     setting beside it).
 */
import { deviceConfigsSchema, type DeviceConfigs, type DeviceKey } from "@academorix/peripherals";

import { parseSavedDevices } from "./parse-saved-devices.function";

/**
 * The saved settings with `device` set to `config`, as JSON.
 *
 * @example
 * withSavedDevice(null, "cardTerminal", { enabled: true, driver: "stripe_terminal" });
 * @throws ZodError when `config` fails the device's schema.
 */
export function withSavedDevice<K extends DeviceKey>(
  saved: string | null,
  device: K,
  config: DeviceConfigs[K],
): string {
  const parsed = deviceConfigsSchema.safeParse(parseSavedDevices(saved));
  const current = parsed.success ? parsed.data : deviceConfigsSchema.parse({});
  return JSON.stringify(deviceConfigsSchema.parse({ ...current, [device]: config }));
}
