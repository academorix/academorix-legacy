/**
 * Purpose: `MinorMoney`, an amount the customer display shows: integer minor units and an ISO 4217 currency, the shape
 *          of `Money` in `@academorix/domain`, so a caller passes its `Money` as is.
 * Boundary: a type only. Never a float and never a formatted string: the display formats it with `formatMoney` in the
 *           customer's locale. `minorMoneySchema` checks the integer and the currency code.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (money in integer minor units); root AGENTS.md rule 3.
 */

/** An amount in minor units. */
export interface MinorMoney {
  /** The amount in the currency's minor unit (fils, dirham cents); a safe integer. */
  readonly amountMinor: number;

  /** The ISO 4217 code (`AED`, `QAR`). */
  readonly currency: string;
}
