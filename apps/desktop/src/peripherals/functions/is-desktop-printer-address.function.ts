// Academorix file contract:
// Purpose: whether a printer address may be used from Electron main: a network printer on a raw printing port
//          (9100 to 9103), a printer device under /dev or a Windows printer share; never empty, never another port.
// Boundary: pure. The address has already passed `printerAddressSchema` (@academorix/peripherals), which names the
//           device forms; this adds the desktop's port rule, so a desk setting can't point main at another service.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (HIGH: renderer content never reaches more than the printer); README "Desk hardware".

import { RAW_PRINT_PORTS } from "../constants/peripherals.constant.ts";

/**
 * True when `address` is usable from main.
 *
 * @example
 * isDesktopPrinterAddress("tcp://10.0.0.21:9100"); // true
 * isDesktopPrinterAddress("tcp://10.0.0.21:6379"); // false: not a printing port
 * isDesktopPrinterAddress("/dev/usb/lp0"); // true
 */
export function isDesktopPrinterAddress(address: string): boolean {
  if (address === "") return false;
  if (!address.startsWith("tcp://")) return true;
  try {
    const port = Number(new URL(address).port);
    return RAW_PRINT_PORTS.includes(port);
  } catch {
    return false;
  }
}
