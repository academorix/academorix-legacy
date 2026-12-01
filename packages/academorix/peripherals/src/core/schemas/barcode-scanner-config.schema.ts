/**
 * Purpose: `barcodeScannerConfigSchema`, one desk's scanner settings: its switch (off by default), its driver (`hid`
 *          in Electron main, `keystroke` in the browser, a till's built-in scanner), the longest gap between two keys
 *          of one scan, and the shortest and longest code accepted.
 * Boundary: a zod schema; `.parse({})` is a scanner that is off. The gap is whole milliseconds (10 to 200, 50 by
 *           default: a person types slower, a scanner faster). Unknown keys are refused.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default); ADR 0052 (the key gap and minimum length of Stackra's
 *                     `HidBarcodeScannerDriver`, see NOTICE).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";

/** A scanner's settings. */
export const barcodeScannerConfigSchema = z
  .strictObject({
    enabled: z.boolean().default(false),
    driver: z.enum(["memory", "hid", "keystroke", "sunmi", "pax"]).default("memory"),
    keyGapMs: z.int().min(10).max(200).default(50),
    minLength: z.int().min(1).max(64).default(3),
    maxLength: z.int().min(1).max(INPUT_LIMITS.scan).default(INPUT_LIMITS.scan),
  })
  .refine((config) => config.minLength <= config.maxLength, {
    message: "The shortest code cannot be longer than the longest",
    path: ["minLength"],
  });
