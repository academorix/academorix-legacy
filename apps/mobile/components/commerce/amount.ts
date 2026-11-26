import { minorToInput as sharedMinorToInput } from "@academorix/logic";

/*
 * Amount text ⇄ integer minor units. The reading and printing are the shared package's
 * (`@academorix/logic`), so the phone and the web read an amount the same way: integer arithmetic
 * only, "." or "," as the decimal mark, thousands marks accepted when grouped by three
 * ("1,250.50"), and "1,500" read as 1500.00 for a two-decimal currency but refused for a
 * three-decimal one (BHD, KWD, OMR, JOD), where it could be 1.5 or 1500.
 */
export { parseMinor } from "@academorix/logic";

/**
 * An amount from the server as the text of an input field. The shared printer throws a RangeError
 * on a value that is not a safe integer (a wrong amount must never print); here that would crash
 * the effect that pre-fills the field, so a bad value fills an EMPTY field instead and the person
 * types the amount. The server only sends integer minor units, so this is an error path.
 */
export function minorToInput(minor: number, currency: string): string {
  return Number.isSafeInteger(minor) ? sharedMinorToInput(minor, currency) : "";
}

/** Half of an amount, rounded down to a whole minor unit. */
export const halfOf = (minor: number): number => Math.floor(minor / 2);
