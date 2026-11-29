// Academorix file contract:
// Purpose: the zod config of the keyboard-wedge scanner driver in main: the longest gap between two keys of one scan,
//          and the shortest and longest code it counts.
// Boundary: a schema only. It reads the fields it needs from `barcodeScanner` of `deviceConfigsSchema` (the same
//           bounds) and drops the rest; a driver whose config fails it refuses its probe and never listens.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (drivers `implements` the h1 ports with a zod config); README "Desk hardware".

import { INPUT_LIMITS } from "@academorix/peripherals";
import { z } from "zod";

/** A keyboard-wedge scanner's settings. */
export const hidScannerConfigSchema = z
  .object({
    keyGapMs: z.int().min(10).max(200),
    minLength: z.int().min(1).max(64),
    maxLength: z.int().min(1).max(INPUT_LIMITS.scan),
  })
  .refine((config) => config.minLength <= config.maxLength, {
    message: "The shortest code cannot be longer than the longest",
    path: ["minLength"],
  });

/** A keyboard-wedge scanner's settings, parsed. */
export type HidScannerConfig = z.output<typeof hidScannerConfigSchema>;
