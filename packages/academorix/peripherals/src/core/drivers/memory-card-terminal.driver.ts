/**
 * Purpose: `MemoryCardTerminalDriver`, the `CardTerminal` driver that pairs in memory: the driver of tests and of local
 *          development (`memory` platform only).
 * Boundary: no device is touched and no card is read. `state` is what a paired terminal reports; a test sets
 *           `isReachable = false` to see pairing refuse with `unavailable` (capability `card_terminal`). It keeps the
 *           pairing's terminal id and provider only (`address` too, as given), never anything else.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/drivers/memory-card-terminal.driver.ts`, now
 *                     `implements CardTerminal`, see NOTICE).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import { TerminalState } from "../../contracts/enums/terminal-state.enum";
import type { CardTerminal } from "../../contracts/ports/card-terminal.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { PairedTerminal } from "../../contracts/types/paired-terminal.type";
import type { TerminalPairing } from "../../contracts/types/terminal-pairing.type";
import { refuse } from "../functions/refuse.function";

/**
 * A card terminal in memory.
 *
 * @example
 * const terminal = new MemoryCardTerminalDriver();
 * await terminal.pair({ terminalId: "T-1", provider: "memory", address: null });
 * terminal.state = TerminalState.Busy;
 */
export class MemoryCardTerminalDriver implements CardTerminal {
  /** Whether a terminal can be reached for pairing. */
  isReachable = true;

  /** What the paired terminal reports. */
  state: TerminalState = TerminalState.Ready;

  /** The paired terminal; null when none is paired. */
  paired: TerminalPairing | null = null;

  /** Pairs while reachable. */
  async pair(pairing: TerminalPairing): Promise<CapabilityResult<PairedTerminal>> {
    if (!this.isReachable) return refuse(PeripheralCapability.CardTerminal, "unavailable");
    this.paired = {
      terminalId: pairing.terminalId,
      provider: pairing.provider,
      address: pairing.address,
    };
    return this.status();
  }

  /** The paired terminal and `state`. */
  async status(): Promise<CapabilityResult<PairedTerminal>> {
    if (this.paired === null) return refuse(PeripheralCapability.CardTerminal, "unavailable");
    const { terminalId, provider } = this.paired;
    return { ok: true, data: { terminalId, provider, state: this.state } };
  }

  /** Forgets the pairing. */
  async unpair(): Promise<CapabilityResult> {
    this.paired = null;
    return { ok: true, data: undefined };
  }
}
