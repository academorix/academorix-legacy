/**
 * Purpose: `scannedCodeSchema`, a code a scanner typed: 1 to 512 characters with no control character except the GS1
 *          separator (U+001D). QR text may be in any script.
 * Boundary: a zod schema. A scanner is a keyboard, so its text is untrusted input; a screen checks every scan with it
 *           before acting on it. It does not decide what the code means: a pickup code is still checked (and spent,
 *           single use) by the server.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (pickup codes single-use, as now).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";
import { hasControlCharacter } from "../functions/has-control-character.function";

/** A scanned code. */
export const scannedCodeSchema = z
  .string()
  .min(1)
  .max(INPUT_LIMITS.scan)
  .refine((code) => !hasControlCharacter(code, true), {
    message: "A scanned code cannot hold control characters",
  });
