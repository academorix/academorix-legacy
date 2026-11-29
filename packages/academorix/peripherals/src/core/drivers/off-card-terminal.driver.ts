/**
 * Purpose: `OffCardTerminalDriver`, the `CardTerminal` of a desk whose terminal is switched off, not available on this
 *          platform, or has no driver here yet: pairing and status refuse with `unavailable` (capability
 *          `card_terminal`); unpairing succeeds, since nothing is paired.
 * Boundary: no device is touched and nothing is kept.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default; card data only inside Stripe Terminal).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { CardTerminal } from "../../contracts/ports/card-terminal.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { PairedTerminal } from "../../contracts/types/paired-terminal.type";
import { refuse } from "../functions/refuse.function";

/**
 * A card terminal that is off.
 *
 * @example
 * await new OffCardTerminalDriver().status(); // { ok: false, error: { code: "unavailable", capability: "card_terminal" } }
 */
export class OffCardTerminalDriver implements CardTerminal {
  /** Refuses; the pairing is not kept. */
  async pair(): Promise<CapabilityResult<PairedTerminal>> {
    return refuse(PeripheralCapability.CardTerminal, "unavailable");
  }

  /** Refuses: nothing is paired. */
  async status(): Promise<CapabilityResult<PairedTerminal>> {
    return refuse(PeripheralCapability.CardTerminal, "unavailable");
  }

  /** Succeeds: nothing is paired. */
  async unpair(): Promise<CapabilityResult> {
    return { ok: true, data: undefined };
  }
}
