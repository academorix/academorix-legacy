// Academorix file contract:
// Purpose: whether a printer address may be used from Electron main on this platform: a network printer on this desk's
//          own network (`localhost` or a private IP address, never a host name) on a raw printing port (9100 to 9103);
//          a printer device under /dev (not on Windows); a printer share on `localhost` or a private IPv4 address
//          (Windows only). Never empty, never another port, never a host on the internet.
// Boundary: pure. The address has already passed `printerAddressSchema` (@academorix/peripherals), which names the
//           device forms; this adds the desktop's host, port and platform rules, so a desk setting (which the page can
//           save through `peripherals.configure`) can't point main at another service or at the internet.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (HIGH: renderer content never reaches more than the printer); README "Desk hardware".

import { RAW_PRINT_PORTS } from "../constants/peripherals.constant.ts";
import { isPrivatePrinterHost } from "./is-private-printer-host.function.ts";
import { shareHostOf, tcpTargetOf } from "./printer-target.function.ts";

/** The platform main runs on (`process.platform`). */
export type PrinterPlatform = typeof process.platform;

/**
 * True when `address` is usable from main on `platform`.
 *
 * @example
 * isDesktopPrinterAddress("tcp://10.0.0.21:9100", "darwin"); // true
 * isDesktopPrinterAddress("tcp://10.0.0.21:6379", "darwin"); // false: not a printing port
 * isDesktopPrinterAddress("tcp://8.8.8.8:9100", "darwin"); // false: not on this desk's network
 * isDesktopPrinterAddress("tcp://printer.example.com:9100", "darwin"); // false: a host name
 * isDesktopPrinterAddress("/dev/usb/lp0", "linux"); // true
 * isDesktopPrinterAddress("\\\\localhost\\Receipt", "win32"); // true
 */
export function isDesktopPrinterAddress(address: string, platform: PrinterPlatform): boolean {
  if (address.startsWith("tcp://")) {
    const target = tcpTargetOf(address);
    return (
      target !== null && RAW_PRINT_PORTS.includes(target.port) && isPrivatePrinterHost(target.host)
    );
  }
  if (address.startsWith("/dev/")) return platform !== "win32";
  const shareHost = shareHostOf(address);
  if (shareHost !== null) return platform === "win32" && isPrivatePrinterHost(shareHost);
  return false;
}
