/*
 * Amount text ⇄ integer minor units. The reading and printing are the shared package's
 * (`@academorix/logic`), so the phone and the web read an amount the same way: integer arithmetic
 * only, "." or "," as the decimal mark, thousands marks accepted when grouped by three
 * ("1,250.50"), and "1,500" read as 1500.00 for a two-decimal currency but refused for a
 * three-decimal one (BHD, KWD, OMR, JOD), where it could be 1.5 or 1500.
 */
export { minorToInput, parseMinor } from "@academorix/logic";

/** Half of an amount, rounded down to a whole minor unit. */
export const halfOf = (minor: number): number => Math.floor(minor / 2);
