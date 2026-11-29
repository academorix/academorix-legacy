/**
 * Purpose: `receiptPrinterConfigSchema`, one desk's receipt printer settings: its switch (off by default), its driver,
 *          its address and its paper width (58 mm = 384 dots, 80 mm = 576 dots, the width a raster receipt is drawn
 *          at).
 * Boundary: a zod schema; `.parse({})` is a printer that is off. An enabled network or device printer (`escpos`,
 *           `epson`, `star`) needs its address; the built-in till printers (`sunmi`, `pax`) do not. Unknown keys are
 *           refused, so no secret or card field can be stored here.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default); ADR 0052 (drivers named after Stackra's
 *                     `PERIPHERAL_DRIVERS`, see NOTICE).
 */
import { z } from "zod";

import { printerAddressSchema } from "./printer-address.schema";

/** The drivers that reach their printer at an address. */
const NEEDS_ADDRESS = new Set<string>(["escpos", "epson", "star"]);

/** A receipt printer's settings. */
export const receiptPrinterConfigSchema = z
  .strictObject({
    enabled: z.boolean().default(false),
    driver: z.enum(["memory", "escpos", "epson", "star", "sunmi", "pax"]).default("memory"),
    address: printerAddressSchema.default(""),
    paperWidthDots: z.union([z.literal(384), z.literal(576)]).default(576),
  })
  .refine(
    (config) => !config.enabled || !NEEDS_ADDRESS.has(config.driver) || config.address !== "",
    {
      message: "An enabled network or device printer needs its address",
      path: ["address"],
    },
  );
