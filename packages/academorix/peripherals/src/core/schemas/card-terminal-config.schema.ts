/**
 * Purpose: `cardTerminalConfigSchema`, one desk's card terminal settings: its switch (off by default) and its driver
 *          (`stripe_terminal` on phones and tablets).
 * Boundary: a zod schema; `.parse({})` is a terminal that is off. Nothing else: the reader is paired at run time, the
 *           Stripe location and connection token come from our server, and no key or card field is ever stored here
 *           (unknown keys are refused).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (card data only inside Stripe Terminal; each device off by default).
 */
import { z } from "zod";

/** A card terminal's settings. */
export const cardTerminalConfigSchema = z.strictObject({
  enabled: z.boolean().default(false),
  driver: z.enum(["memory", "stripe_terminal"]).default("memory"),
});
