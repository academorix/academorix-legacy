/**
 * Purpose: `customerDisplayConfigSchema`, one desk's customer display settings: its switch (off by default) and its
 *          driver (`channel`, a second Electron window; `external`, a device on a phone or tablet).
 * Boundary: a zod schema; `.parse({})` is a display that is off. Unknown keys are refused.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default); ADR 0052 (drivers named after Stackra's
 *                     `PERIPHERAL_DRIVERS`, see NOTICE).
 */
import { z } from "zod";

/** A customer display's settings. */
export const customerDisplayConfigSchema = z.strictObject({
  enabled: z.boolean().default(false),
  driver: z.enum(["memory", "channel", "external"]).default("memory"),
});
