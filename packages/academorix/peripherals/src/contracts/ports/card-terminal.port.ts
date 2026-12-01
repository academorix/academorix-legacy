/**
 * Purpose: the `CardTerminal` port: pairing an integrated card terminal (Stripe Terminal reader or Tap to Pay) to the
 *          desk and reporting its state. The payment itself (amount, card, outcome) happens inside the provider's SDK;
 *          this port only pairs and reports.
 * Boundary: an interface. No method takes or returns card data, and no secret: the connection token comes from our
 *           server to the SDK, never through this port. Refusals use capability `card_terminal`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (card data only inside Stripe Terminal); ADR 0052 (copied from Stackra
 *                     `contracts/ports/card-terminal.port.ts`, see NOTICE).
 */
import type { CapabilityResult } from "../types/capability-result.type";
import type { PairedTerminal } from "../types/paired-terminal.type";
import type { TerminalPairing } from "../types/terminal-pairing.type";

/**
 * The integrated card terminal.
 *
 * @example
 * const paired = await peripherals.cardTerminal.pair({ terminalId: "WSC513", provider: "stripe_terminal", address: null });
 * const state = await peripherals.cardTerminal.status(); // { ok: true, data: { terminalId, provider, state: "ready" } }
 */
export interface CardTerminal {
  /** Pairs the terminal to this desk, replacing any terminal paired before. */
  pair(pairing: TerminalPairing): Promise<CapabilityResult<PairedTerminal>>;

  /** The paired terminal and its state; refuses with `unavailable` when none is paired. */
  status(): Promise<CapabilityResult<PairedTerminal>>;

  /** Forgets the paired terminal; succeeds when none is paired. */
  unpair(): Promise<CapabilityResult>;
}
