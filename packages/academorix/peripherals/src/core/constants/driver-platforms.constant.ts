/**
 * Purpose: `DRIVER_PLATFORMS`, where each driver may run: `memory` only on the memory platform; `escpos`, `zpl`, `hid`
 *          and `channel` on the desktop (Electron main, node:net and node:fs only); `epson`, `star`, `sunmi`, `pax`,
 *          `stripe_terminal` and `external` on phones and tablets (Expo modules); `keystroke` in the browser;
 *          `printer_kick` wherever a receipt printer can run.
 * Boundary: frozen data, read by `createPeripherals`; a device whose driver does not run on the platform refuses
 *           (`wrong_platform`). So the web console gets the keystroke scanner and nothing else, and a memory driver
 *           can never stand in for a real device in a shipped app.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (no driver runs in the web console; drivers in Electron main or native modules);
 *                     ADR 0052 (driver names of Stackra's `PERIPHERAL_DRIVERS`, see NOTICE).
 */
import type { DeviceDriver } from "../types/device-driver.type";
import type { PeripheralsPlatform } from "../types/peripherals-platform.type";

/** The platforms each driver runs on. */
export const DRIVER_PLATFORMS: Readonly<Record<DeviceDriver, readonly PeripheralsPlatform[]>> =
  Object.freeze({
    memory: ["memory"],
    escpos: ["desktop"],
    zpl: ["desktop"],
    hid: ["desktop"],
    channel: ["desktop"],
    epson: ["native"],
    star: ["native"],
    sunmi: ["native"],
    pax: ["native"],
    stripe_terminal: ["native"],
    external: ["native"],
    keystroke: ["web"],
    printer_kick: ["desktop", "native", "memory"],
  });
