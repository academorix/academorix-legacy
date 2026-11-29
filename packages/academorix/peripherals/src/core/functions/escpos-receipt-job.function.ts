/**
 * Purpose: `escposReceiptJob`, the ESC/POS bytes of a whole receipt: its raster (`GS v 0`) when it has one, its text
 *          lines otherwise, then the feed past the cutter and a partial cut.
 * Boundary: pure. Text goes through `escposReceipt`'s rule (printable ASCII only), so no line can carry a command; a
 *           raster goes through `escposRaster`'s checks. The lines of a raster receipt are not printed.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (Arabic receipts print as raster); ADR 0052 (the shape of Stackra
 *                     `core/functions/escpos-kitchen-ticket.function.ts` without the buzzer, see NOTICE).
 */
import type { Receipt } from "../../contracts/types/receipt.type";
import { escposRaster } from "./escpos-raster.function";
import { escposReceipt } from "./escpos-receipt.function";

/** ESC and GS. */
const ESC = 0x1b;
const GS = 0x1d;

/**
 * The bytes that print `receipt` and cut.
 *
 * @example
 * escposReceiptJob({ orderId: "pay_1", lines: ["Total 12.00"] }); // the same bytes as escposReceipt(["Total 12.00"])
 * @throws RangeError when the raster is malformed (see `escposRaster`).
 */
export function escposReceiptJob(receipt: Receipt): Uint8Array {
  if (receipt.raster === undefined) return escposReceipt(receipt.lines);
  const raster = escposRaster(receipt.raster);
  const bytes = new Uint8Array(2 + raster.length + 6);
  bytes.set([ESC, 0x40], 0);
  bytes.set(raster, 2);
  bytes.set([ESC, 0x64, 4, GS, 0x56, 0x01], 2 + raster.length);
  return bytes;
}
