/**
 * Purpose: `deviceConfigsSchema`, every peripheral setting of one desk (one device), the zod config the drivers take
 *          instead of Stackra's `PeripheralsConfig` class: the receipt and label printers, the cash drawer, the
 *          scanner, the card terminal and the customer display.
 * Boundary: a zod schema; `.parse({})` gives every device switched off. It holds device-local settings only (addresses
 *           on the desk's own network, pins, timings), never a secret or card data (strict at every level). The
 *           academy's Ops switch per device is the server's answer and is passed to `createPeripherals` beside it.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default); ADR 0052 (copy, don't depend).
 */
import { z } from "zod";

import { barcodeScannerConfigSchema } from "./barcode-scanner-config.schema";
import { cardTerminalConfigSchema } from "./card-terminal-config.schema";
import { cashDrawerConfigSchema } from "./cash-drawer-config.schema";
import { customerDisplayConfigSchema } from "./customer-display-config.schema";
import { labelPrinterConfigSchema } from "./label-printer-config.schema";
import { receiptPrinterConfigSchema } from "./receipt-printer-config.schema";

/** One desk's peripheral settings. */
export const deviceConfigsSchema = z.strictObject({
  receiptPrinter: receiptPrinterConfigSchema.prefault({}),
  labelPrinter: labelPrinterConfigSchema.prefault({}),
  cashDrawer: cashDrawerConfigSchema.prefault({}),
  barcodeScanner: barcodeScannerConfigSchema.prefault({}),
  cardTerminal: cardTerminalConfigSchema.prefault({}),
  customerDisplay: customerDisplayConfigSchema.prefault({}),
});
