/*
 * The credit an operator types for an academy (the tenant page's "Add credit" dialog) as whole minor
 * units. Read by the shared parser, so there is no float scaling: "1.005" is refused for a
 * two-decimal currency instead of rounding to a neighbouring amount, "1,250.50" is 1250.50, and "1,500"
 * is 1500.00 for a two-decimal currency and refused for a three-decimal one (BHD, KWD, OMR, JOD),
 * where it could be 1.5 or 1500. The server still decides whether the credit is allowed.
 */
import { parseMinor } from "@academorix/logic";

/** A positive amount in minor units; null when the text is not a valid amount for the currency, or is zero. */
export function creditAmountMinor(text: string, currency: string | null): number | null {
  if (!currency) return null;
  const minor = parseMinor(text, currency);
  return minor !== null && minor > 0 ? minor : null;
}
