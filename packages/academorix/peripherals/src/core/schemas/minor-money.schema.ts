/**
 * Purpose: `minorMoneySchema`, an amount in integer minor units with its ISO 4217 code: the money the customer display
 *          shows.
 * Boundary: a zod schema; strict. The amount is a safe integer (never a float); the code is three capital letters.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (money in integer minor units); root AGENTS.md rule 3.
 */
import { z } from "zod";

/** An amount in minor units. */
export const minorMoneySchema = z.strictObject({
  amountMinor: z.int(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
