// Academorix file contract:
// Purpose: the zod config of the ESC/POS receipt printer and the ZPL label printer drivers in main: the printer's
//          address, in a form @academorix/peripherals accepts and on a raw printing port.
// Boundary: a schema only. It reads the fields it needs from a device config (`receiptPrinter`, `labelPrinter` of
//           `deviceConfigsSchema`) and drops the rest; a driver whose config fails it refuses every call.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (drivers `implements` the h1 ports with a zod config); README "Desk hardware".

import { printerAddressSchema } from "@academorix/peripherals";
import { z } from "zod";

import { isDesktopPrinterAddress } from "../functions/is-desktop-printer-address.function.ts";

/** A desktop printer's settings. */
export const desktopPrinterConfigSchema = z.object({
  address: printerAddressSchema.refine(isDesktopPrinterAddress, {
    message:
      "Expected tcp://<host>:9100 to 9103, a printer device under /dev or \\\\<host>\\<printer>",
  }),
});

/** A desktop printer's settings, parsed. */
export type DesktopPrinterConfig = z.output<typeof desktopPrinterConfigSchema>;
