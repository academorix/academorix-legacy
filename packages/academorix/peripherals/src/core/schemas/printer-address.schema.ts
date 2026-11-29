/**
 * Purpose: `printerAddressSchema`, where a printer is reached: empty (none set), a network printer
 *          (`tcp://10.0.0.20:9100`, `tcp://[fe80::1]:9100`), a printer device (`/dev/usb/lp0`, `/dev/ttyUSB0`,
 *          `/dev/cu.usbserial-1410`) or a Windows printer share (`\\localhost\Receipt`).
 * Boundary: a zod schema; nothing here is a secret. Tighter than Stackra's (`^[/\\]\S`): a device path names a printer
 *           device only (a parallel or USB printer `lp`, `usblp`, `usb/lp`; a serial or Bluetooth port `ttyUSB`,
 *           `ttyACM`, `ttyS`, `rfcomm`; a macOS `cu.` or `tty.` port), never another file under `/dev` (`/dev/shm`,
 *           `/dev/fd`, `/dev/stdout`, a disk or memory), so a configured address can never make the Electron main
 *           process write to a file, its own streams or a disk. The port is 1 to 65535.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model; ADR 0052 (derived from Stackra
 *                     `core/constants/peripherals-config-schema.constant.ts`, see NOTICE).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";

/** A network printer: a host name, an IPv4 address or a bracketed IPv6 address, and a port. */
const NETWORK =
  /^tcp:\/\/(?:[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\]):(\d{1,5})$/;

/** A printer device: a numbered Linux printer, serial or Bluetooth port, or a named macOS port. */
const PRINTER_DEVICE =
  /^\/dev\/(?:(?:lp|usblp|usb\/lp|ttyUSB|ttyACM|ttyS|rfcomm)\d{1,3}|(?:cu|tty)\.[A-Za-z0-9][A-Za-z0-9_-]{0,63})$/;

/** A Windows printer share. */
const WINDOWS_SHARE = /^\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9 ._-]+$/;

/** Whether `value` is one of the address forms above (or empty). */
function isPrinterAddress(value: string): boolean {
  if (value === "") return true;
  const network = NETWORK.exec(value);
  if (network !== null) {
    const port = Number(network[1]);
    return port >= 1 && port <= 65_535;
  }
  return PRINTER_DEVICE.test(value) || WINDOWS_SHARE.test(value);
}

/** A printer address. */
export const printerAddressSchema = z.string().max(INPUT_LIMITS.address).refine(isPrinterAddress, {
  message: "Expected tcp://<host>:<port>, a printer device under /dev or \\\\<host>\\<printer>",
});
