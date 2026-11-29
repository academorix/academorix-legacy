/**
 * Purpose: `customerDisplayViewSchema`, a view a screen hands the customer display: up to 100 lines of a safe label (up
 *          to 128 characters) and an amount in minor units, the total, and a safe message (up to 256 characters).
 * Boundary: a zod schema; strict at every level. Text with a control character or a card number is refused.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (money in minor units; card data never in our code).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";
import { minorMoneySchema } from "./minor-money.schema";
import { safeTextSchema } from "./safe-text.schema";

/** One screen of the customer display. */
export const customerDisplayViewSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        label: safeTextSchema(INPUT_LIMITS.displayLabel),
        amount: minorMoneySchema,
      }),
    )
    .max(INPUT_LIMITS.displayLines),
  total: minorMoneySchema.nullable(),
  message: safeTextSchema(INPUT_LIMITS.displayMessage).nullable(),
});
