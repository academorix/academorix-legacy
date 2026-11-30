/**
 * Purpose: `readDeskDevices(storage)`, this browser's saved desk device settings as stored, for
 *          `createConsolePeripherals` to parse.
 * Boundary: reads one key (`DESK_DEVICES_KEY`); never writes. Storage that is missing or throws (a private window,
 *           blocked site data) and text that is not JSON all read as `{}`, which parses to every device off. The value
 *           is untrusted until `deviceConfigsSchema` has parsed it.
 * Runtime: browser (node in tests)
 * Governing contract: ACA-2792 wave h3 (each device off by default).
 */
import { DESK_DEVICES_KEY } from "../constants/peripherals.constant";

/** The part of `localStorage` this reads. */
export interface DeskStorage {
  getItem(key: string): string | null;
}

/**
 * The saved settings, or `{}`.
 *
 * @example
 * readDeskDevices(localStorage); // { barcodeScanner: { enabled: true, driver: "keystroke" } }
 */
export function readDeskDevices(storage: DeskStorage | undefined): unknown {
  if (storage === undefined) return {};
  try {
    const saved = storage.getItem(DESK_DEVICES_KEY);
    return saved === null ? {} : JSON.parse(saved);
  } catch {
    return {};
  }
}
