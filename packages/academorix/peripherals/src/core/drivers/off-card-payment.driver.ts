/**
 * Purpose: `OffCardPaymentDriver`, the `CardPayment` of a desk whose card terminal is switched off, not available on
 *          this platform, or has no driver here yet: every call refuses with `unavailable` (capability
 *          `card_terminal`) except `cancel`, which succeeds since nothing runs.
 * Boundary: no device is touched, no server is asked and nothing is kept.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (each device off by default; card data only inside Stripe Terminal).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { CardPayment } from "../../contracts/ports/card-payment.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { CollectedPayment } from "../../contracts/types/collected-payment.type";
import type { PairedTerminal } from "../../contracts/types/paired-terminal.type";
import { refuse } from "../functions/refuse.function";

/**
 * Card payments that are off.
 *
 * @example
 * await new OffCardPaymentDriver().supportsTapToPay(); // { ok: false, error: { code: "unavailable", capability: "card_terminal" } }
 */
export class OffCardPaymentDriver implements CardPayment {
  /** Refuses: the terminal is off. */
  async supportsTapToPay(): Promise<CapabilityResult<boolean>> {
    return refuse(PeripheralCapability.CardTerminal, "unavailable");
  }

  /** Refuses: the terminal is off. */
  async connectTapToPay(): Promise<CapabilityResult<PairedTerminal>> {
    return refuse(PeripheralCapability.CardTerminal, "unavailable");
  }

  /** Refuses: the terminal is off; no payment is started. */
  async collect(): Promise<CapabilityResult<CollectedPayment>> {
    return refuse(PeripheralCapability.CardTerminal, "unavailable");
  }

  /** Succeeds: nothing runs. */
  async cancel(): Promise<CapabilityResult> {
    return { ok: true, data: undefined };
  }
}
