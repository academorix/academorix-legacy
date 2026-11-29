/**
 * Purpose: `TerminalState`, what a paired card terminal reports: ready for a payment, busy with one, or unreachable.
 * Boundary: a frozen value plus the type of the same name. The payment itself happens inside the provider's SDK
 *           (Stripe Terminal); this is only the pairing's report.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/enums/terminal-state.enum.ts`, see NOTICE).
 */

/** A card terminal's state. */
export const TerminalState = Object.freeze({
  /** Paired and idle. */
  Ready: "ready",
  /** Paired and taking a payment. */
  Busy: "busy",
  /** Paired but not answering. */
  Offline: "offline",
});

/** One of the codes above. */
export type TerminalState = (typeof TerminalState)[keyof typeof TerminalState];
