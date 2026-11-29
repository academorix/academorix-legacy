// Academorix file contract:
// Purpose: `deviceConfigStore`, this desk's device settings (`peripherals.json` in the app's data folder): which devices
//          the desk has, their drivers, printer addresses, the drawer pin and the scanner's timing.
// Boundary: over the desktop layer's file port (main passes node:fs under app.getPath("userData")); never web storage.
//           A missing, unreadable or malformed file is every device off. Holds device-local settings only: no personal
//           data, no secret.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (every device off by default); AGENTS.md PII row "Desk device settings".

import type { DeviceConfigs } from "@academorix/peripherals";

import type { DataFilePort } from "../../functions/shell-state.function.ts";
import { DEVICES_FILE } from "../constants/peripherals.constant.ts";
import { deskDevicesOff, parseDeskDevices } from "./parse-desk-devices.function.ts";

export interface DeviceConfigStore {
  /** The desk's settings now (every device off when none are saved or they don't check out). */
  get(): Promise<DeviceConfigs>;
  /** Saves settings already checked by `parseDeskDevices`; throws when the folder can't be written. */
  set(devices: DeviceConfigs): Promise<void>;
}

/** The JSON in `text`, or undefined when it is not JSON. */
function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The store over `files`.
 *
 * @example
 * const store = deviceConfigStore(files, console.warn);
 * (await store.get()).receiptPrinter.enabled; // false on a new desk
 */
export function deviceConfigStore(
  files: DataFilePort,
  warn: (message: string) => void,
): DeviceConfigStore {
  return {
    async get() {
      let text: string | null;
      try {
        text = await files.read(DEVICES_FILE);
      } catch {
        text = null;
      }
      if (text === null) return deskDevicesOff();
      const devices = parseDeskDevices(json(text));
      if (devices !== null) return devices;
      warn(`${DEVICES_FILE} does not check out; every desk device is off`);
      return deskDevicesOff();
    },
    async set(devices) {
      await files.write(DEVICES_FILE, `${JSON.stringify(devices, null, 2)}\n`);
    },
  };
}
