/**
 * Purpose: `labelSchema`, a label a screen hands the label printer: a job id of 1 to 64 id characters, 1 to 999 copies,
 *          and either one ZPL label of up to 64 KiB or a raster.
 * Boundary: a zod schema; strict. A ZPL document must be exactly one label (`^XA` first, `^XZ` last and nowhere else)
 *           made only of label commands (`isZplLabel`, an allow-list matched without regard to case: no prefix change,
 *           no setup, save, storage or network command, no `~`) and no control character other than tab and line
 *           breaks, so a page cannot reconfigure, reset, wipe or reflash the printer.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model; ADR 0052 (derived from the checks of Stackra
 *                     `desktop/bridges/print-label.bridge.ts`, tightened to an allow-list, see NOTICE).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";
import { hasControlCharacter } from "../functions/has-control-character.function";
import { isZplLabel } from "../functions/is-zpl-label.function";
import { rasterImageSchema } from "./raster-image.schema";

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
      .refine(isZplLabel, { message: "Expected one ZPL label (^XA to ^XZ) of label commands only" })
      .refine((zpl) => !hasControlCharacter(zpl.replace(/[\t\r\n]/g, "")), {
        message: "ZPL cannot hold control characters",
      }),
  }),
  z.strictObject({ ...job, format: z.literal("raster"), raster: rasterImageSchema }),
]);
