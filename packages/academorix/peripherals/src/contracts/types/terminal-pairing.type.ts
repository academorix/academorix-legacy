/**
 * Purpose: `TerminalPairing`, what pairing a card terminal to the desk needs: the terminal's id as its provider knows
 *          it, the provider key and where the desk reaches it.
 * Boundary: a type only; never a secret and never card data: the provider's credentials stay on our server
 *           (connection tokens) and card data stays inside the provider's SDK.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (card data only inside Stripe Terminal); ADR 0052 (copied from Stackra
 *                     `contracts/types/terminal-pairing.type.ts`, see NOTICE).
 */

/** A terminal to pair. */
export interface TerminalPairing {
  /** The terminal's id at its provider (a reader serial or a terminal id). */
  readonly terminalId: string;

  /** The provider key (`stripe_terminal`, `memory`). */
  readonly provider: string;

  /** The terminal's LAN address where the provider uses one; null when the provider routes through its cloud. */
  readonly address: string | null;
}
