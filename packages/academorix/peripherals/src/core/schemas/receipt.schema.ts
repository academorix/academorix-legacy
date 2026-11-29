/**
 * Purpose: `receiptSchema`, a receipt a screen hands the receipt printer: an order or payment id of 1 to 64 id
 *          characters, up to 1000 safe lines of up to 256 characters, and an optional raster at most 576 dots across.
 * Boundary: a zod schema; strict. The desktop Bridge (wave h2) and the native module binding (wave h4) check every
 *           receipt with it before a driver sees it. A line with a control character or a card number is refused.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model; ADR 0052 (limits of Stackra `desktop/bridges/print-receipt.bridge.ts`,
 *                     see NOTICE).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";
import { rasterImageSchema } from "./raster-image.schema";
import { safeTextSchema } from "./safe-text.schema";

/** A receipt to print. */
export const receiptSchema = z.strictObject({
  orderId: z
    .string()
    .min(1)
    .max(INPUT_LIMITS.orderId)
    .regex(/^[A-Za-z0-9_.:-]+$/),
  lines: z.array(safeTextSchema(INPUT_LIMITS.receiptLine)).max(INPUT_LIMITS.receiptLines),
  raster: rasterImageSchema
    .refine((raster) => raster.width <= INPUT_LIMITS.receiptRasterWidth, {
      message: "A receipt raster is at most 576 dots across",
      path: ["width"],
    })
    .optional(),
});
