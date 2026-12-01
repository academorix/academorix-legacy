/**
 * Purpose: `parseSavedDevices(text)`, this device's saved desk device settings (the JSON stored under
 *          `MOBILE_DESK_DEVICES_KEY`) as a value for `createMobilePeripherals` to parse.
 * Boundary: pure. Nothing stored (null) and text that is not JSON both read as `{}`, which `deviceConfigsSchema` parses
 *           to every device off. The value is untrusted until that schema has parsed it.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (each device off by default).
 */

/**
 * The saved settings, or `{}`.
 *
 * @example
 * parseSavedDevices('{"receiptPrinter":{"enabled":true,"driver":"sunmi"}}'); // { receiptPrinter: { enabled: true, driver: "sunmi" } }
 * parseSavedDevices(null); // {}
 */
export function parseSavedDevices(text: string | null): unknown {
  if (text === null) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
