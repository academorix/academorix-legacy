// Academorix file contract:
// Purpose: the zod config of the ESC/POS receipt printer and the ZPL label printer drivers in main: the printer's
//          address, in a form @academorix/peripherals accepts, on this desk's own network and a raw printing port, in a
//          form of the platform main runs on.
// Boundary: a schema only. It reads the fields it needs from a device config (`receiptPrinter`, `labelPrinter` of
//           `deviceConfigsSchema`) and drops the rest; a driver whose config fails it refuses every call.
//           `desktopPrinterConfigSchema` is for the running platform; tests pick one with `desktopPrinterConfigSchemaFor`.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (drivers `implements` the h1 ports with a zod config); README "Desk hardware".

import { printerAddressSchema } from "@academorix/peripherals";
import { z } from "zod";

import {
  isDesktopPrinterAddress,
  type PrinterPlatform,
} from "../functions/is-desktop-printer-address.function.ts";

/** The refusal message: the forms main accepts. */
const MESSAGE =
  "Expected tcp://<private address>:9100 to 9103, a printer device under /dev or \\\\<localhost or private address>\\<printer>";

/**
 * A desktop printer's settings on `platform`.
 *
 * @example
 * desktopPrinterConfigSchemaFor("win32").safeParse({ address: "\\\\localhost\\Receipt" }).success; // true
 */
export function desktopPrinterConfigSchemaFor(platform: PrinterPlatform) {
  return z.object({
    address: printerAddressSchema.refine((address) => isDesktopPrinterAddress(address, platform), {
      message: MESSAGE,
    }),
  });
}

/** A desktop printer's settings on the platform main runs on. */
export const desktopPrinterConfigSchema = desktopPrinterConfigSchemaFor(process.platform);

/** A desktop printer's settings, parsed. */
export type DesktopPrinterConfig = z.output<typeof desktopPrinterConfigSchema>;
