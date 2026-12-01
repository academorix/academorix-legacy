/**
 * Purpose: `CustomerDisplayLine`, one line the customer sees on the desk's customer-facing display: a label and its
 *          amount in integer minor units.
 * Boundary: a type only; text and money, never markup. The label is already translated by the caller; the amount is
 *           formatted by the display (Stackra carried a formatted string here; Academorix keeps money in minor units).
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/types/customer-display-line.type.ts`, see
 *                     NOTICE); root AGENTS.md rule 3.
 */
import type { MinorMoney } from "./minor-money.type";

/** A displayed line. */
export interface CustomerDisplayLine {
  /** What the line is (`Term fee, Under 10s`). */
  readonly label: string;

  /** Its amount. */
  readonly amount: MinorMoney;
}
