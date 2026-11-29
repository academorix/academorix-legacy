/**
 * Purpose: `CustomerDisplayView`, what the customer-facing display shows: the basket lines, the total and a message
 *          (a greeting, "please tap your card"), the text already in the customer's language.
 * Boundary: a type only; plain data, so it crosses a window or a device boundary as JSON. Money stays in minor units.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/types/customer-display-view.type.ts`, see
 *                     NOTICE).
 */
import type { CustomerDisplayLine } from "./customer-display-line.type";
import type { MinorMoney } from "./minor-money.type";

/** One screen of the customer display. */
export interface CustomerDisplayView {
  /** The basket lines, in order. */
  readonly lines: readonly CustomerDisplayLine[];

  /** The total; null hides it. */
  readonly total: MinorMoney | null;

  /** A message under the basket; null for none. */
  readonly message: string | null;
}
