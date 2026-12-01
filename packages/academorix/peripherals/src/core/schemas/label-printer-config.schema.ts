/**
 * Purpose: `labelPrinterConfigSchema`, one desk's label printer settings: its switch (off by default), its driver
 *          (`zpl` on the desktop), its address and its resolution.
 * Boundary: a zod schema; `.parse({})` is a printer that is off. An enabled `zpl` printer needs its address. Unknown
 *           keys are refused.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default); ADR 0052 (drivers named after Stackra's
 *                     `PERIPHERAL_DRIVERS`, see NOTICE).
 */
import { z } from "zod";

import { printerAddressSchema } from "./printer-address.schema";

/** A label printer's settings. */
export const labelPrinterConfigSchema = z
  .strictObject({
    enabled: z.boolean().default(false),
    driver: z.enum(["memory", "zpl"]).default("memory"),
    address: printerAddressSchema.default(""),
    dpi: z.union([z.literal(203), z.literal(300)]).default(203),
  })
  .refine((config) => !config.enabled || config.driver !== "zpl" || config.address !== "", {
    message: "An enabled ZPL printer needs its address",
    path: ["address"],
  });
