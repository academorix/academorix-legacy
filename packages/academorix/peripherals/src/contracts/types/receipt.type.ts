/**
 * Purpose: `Receipt`, what a receipt printer prints: the order or payment it belongs to and its lines, already laid
 *          out, translated and formatted by the caller (`formatMoney` for amounts), or the receipt already drawn as a
 *          1-bit image (an Arabic receipt).
 * Boundary: a type only. Lines are text, never printer commands: a text driver prints printable ASCII only and turns
 *           everything else into `?`, so a caller cannot reach the drawer or the cutter through a line. A raster, when
 *           given, is printed instead of the lines; the lines stay for the memory driver and the record. Card numbers
 *           never appear in a receipt (`receiptSchema` refuses them).
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/types/receipt.type.ts`, with the raster of
 *                     its kitchen ticket, see NOTICE).
 */
import type { RasterImage } from "./raster-image.type";

/** A receipt to print. */
export interface Receipt {
  /** The order or payment the receipt is for; the printed result names it back. */
  readonly orderId: string;

  /** The lines, top to bottom, as they should read on paper. */
  readonly lines: readonly string[];

  /** The receipt drawn as a 1-bit image, printed instead of the lines; absent for a text receipt. */
  readonly raster?: RasterImage | undefined;
}
