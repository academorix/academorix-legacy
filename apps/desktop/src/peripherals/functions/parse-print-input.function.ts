// Academorix file contract:
// Purpose: checks what a page sends to the print bridges: a receipt (`receiptSchema`) or a label (`labelSchema`), with
//          Stackra's input limits (an order or job id up to 64 characters, up to 1000 lines of up to 256 characters,
//          1 to 999 copies, a ZPL document up to 64 KiB of label commands, a raster up to 1 MiB).
// Boundary: pure; answers the parsed value or null (the bridge then refuses the call and nothing reaches a printer).
//           The limits and rules live in @academorix/peripherals (`INPUT_LIMITS`), copied from Stackra's print bridges.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (keep Stackra's input limits); Stackra PrintReceiptBridge / PrintLabelBridge (NOTICE).

import { labelSchema, receiptSchema, type Label, type Receipt } from "@academorix/peripherals";

/**
 * The receipt in `input`, or null.
 *
 * @example
 * parseReceipt({ orderId: "pay_1", lines: ["Total 12.00"] }); // { orderId: "pay_1", lines: ["Total 12.00"] }
 * parseReceipt({ orderId: "x".repeat(65), lines: [] }); // null
 */
export function parseReceipt(input: unknown): Receipt | null {
  const parsed = receiptSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

/**
 * The label in `input`, or null.
 *
 * @example
 * parseLabel({ jobId: "kit_12", copies: 1, format: "zpl", zpl: "^XA^FDKit^FS^XZ" }); // the label
 * parseLabel({ jobId: "kit_12", copies: 1, format: "zpl", zpl: "~JR" }); // null: a host command
 */
export function parseLabel(input: unknown): Label | null {
  const parsed = labelSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
