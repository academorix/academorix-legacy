/**
 * Purpose: `cashDrawerConfigSchema`, one desk's cash drawer settings: its switch (off by default), its driver
 *          (`printer_kick` through the receipt printer, or a till's built-in drawer) and the printer connector pin.
 * Boundary: a zod schema; `.parse({})` is a drawer that is off. Unknown keys are refused.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default); ADR 0052 (drivers named after Stackra's
 *                     `PERIPHERAL_DRIVERS`, see NOTICE).
 */
import { z } from "zod";

/** A cash drawer's settings. */
export const cashDrawerConfigSchema = z.strictObject({
  enabled: z.boolean().default(false),
  driver: z.enum(["memory", "printer_kick", "sunmi", "pax"]).default("memory"),
  pin: z.union([z.literal(2), z.literal(5)]).default(2),
});
