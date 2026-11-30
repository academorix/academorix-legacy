/**
 * Purpose: `PairedTerminal`, a card terminal paired to this desk, and its state when asked.
 * Boundary: a type only: exactly these three fields, so no card data can ride along (the shared port test checks the
 *           keys of every driver's answer).
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/types/paired-terminal.type.ts`, see NOTICE).
 */
import type { TerminalState } from "../enums/terminal-state.enum";

/** The paired terminal. */
export interface PairedTerminal {
  /** The terminal's id at its provider. */
  readonly terminalId: string;

  /** The provider key. */
  readonly provider: string;

  /** Its state now. */
  readonly state: TerminalState;
}
