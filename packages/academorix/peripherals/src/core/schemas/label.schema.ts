/**
 * Purpose: `labelSchema`, a label a screen hands the label printer: a job id of 1 to 64 id characters, 1 to 999 copies,
 *          and either one ZPL label of up to 64 KiB or a raster.
 * Boundary: a zod schema; strict. A ZPL document must be exactly one label (`^XA` to `^XZ`) with no host-control
 *           command (`~…`), no `^J` setup command and no control character other than tab and line breaks, so a page
 *           cannot reconfigure, reset or reflash the printer.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model; ADR 0052 (the checks of Stackra `desktop/bridges/print-label.bridge.ts`,
 *                     see NOTICE).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";
import { hasControlCharacter } from "../functions/has-control-character.function";
import { rasterImageSchema } from "./raster-image.schema";

/** One label, with no host-control (`~`) or `^J` setup command. */
const SAFE_ZPL = /^\s*\^XA(?:(?!\^XA|\^J|~)[\s\S])*\^XZ\s*$/;

/** The job id and copies every label has. */
const job = {
  jobId: z
    .string()
    .min(1)
    .max(INPUT_LIMITS.jobId)
    .regex(/^[A-Za-z0-9_.:-]+$/),
  copies: z.int().min(1).max(INPUT_LIMITS.copies),
};

/** A label to print. */
export const labelSchema = z.discriminatedUnion("format", [
  z.strictObject({
    ...job,
    format: z.literal("zpl"),
    zpl: z
      .string()
      .max(INPUT_LIMITS.zpl)
      .regex(SAFE_ZPL, { message: "Expected one ZPL label (^XA to ^XZ) with no ~ or ^J command" })
      .refine((zpl) => !hasControlCharacter(zpl.replace(/[\t\r\n]/g, "")), {
        message: "ZPL cannot hold control characters",
      }),
  }),
  z.strictObject({ ...job, format: z.literal("raster"), raster: rasterImageSchema }),
]);
