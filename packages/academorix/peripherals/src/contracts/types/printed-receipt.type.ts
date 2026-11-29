/**
 * Purpose: `PrintedReceipt`, what a successful receipt print answers: which printer took the job and for which order.
 * Boundary: a type only. `printer` names the printer as its driver knows it (`memory`, an ESC/POS address on the
 *           desk's own network or machine); it is shown to the user, never sent to a server by this package.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/types/printed-receipt.type.ts`, see NOTICE).
 */

/** A receipt the printer accepted. */
export interface PrintedReceipt {
  /** The printer that took the job. */
  readonly printer: string;

  /** The order of the receipt, as given. */
  readonly orderId: string;
}
