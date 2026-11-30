/**
 * Purpose: `rasterImageSchema`, a 1-bit image a screen hands a printer: a whole size, packed rows in a `Uint8Array` of
 *          exactly `ceil(width / 8) × height` bytes, at most 2048 dots across and 1 MiB in all.
 * Boundary: a zod schema; strict, so nothing else rides along. The bytes are checked for size only: any bit pattern is
 *           an image, never a command, because the encoders frame it themselves.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model; ADR 0052 (the checks of Stackra `desktop/bridges/print-label.bridge.ts`,
 *                     see NOTICE).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";

/** A packed 1-bit image. */
export const rasterImageSchema = z
  .strictObject({
    width: z.int().min(1).max(INPUT_LIMITS.rasterWidth),
    height: z.int().min(1),
    data: z.instanceof(Uint8Array).refine((data) => data.length <= INPUT_LIMITS.rasterBytes, {
      message: "A raster is at most 1 MiB",
    }),
  })
  .refine((raster) => raster.data.length === Math.ceil(raster.width / 8) * raster.height, {
    message: "A raster needs ceil(width / 8) × height bytes",
    path: ["data"],
  });
