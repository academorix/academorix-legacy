/**
 * Purpose: `MemoryCardPaymentDriver`, the `CardPayment` driver that takes cards in memory: the driver of tests and of
 *          local development (`memory` platform only).
 * Boundary: no device is touched, no server is asked and no card is read. A test sets `isReachable = false` to see
 *           every call refuse with `unavailable` (capability `card_terminal`), `isTapToPaySupported` for this phone,
 *           and `outcome` / `serverAmount` for the next collect. It keeps the requests it was given (order ids and
 *           amounts) and nothing else.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (one shared test runs every port against the memory drivers).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import { TerminalState } from "../../contracts/enums/terminal-state.enum";
import type { CardPayment } from "../../contracts/ports/card-payment.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { CardPaymentRequest } from "../../contracts/types/card-payment-request.type";
import type {
  CardPaymentOutcome,
  CollectedPayment,
} from "../../contracts/types/collected-payment.type";
import type { MinorMoney } from "../../contracts/types/minor-money.type";
import type { PairedTerminal } from "../../contracts/types/paired-terminal.type";
import { refuse } from "../functions/refuse.function";

/**
 * Card payments in memory.
 *
 * @example
 * const payments = new MemoryCardPaymentDriver();
 * payments.outcome = "declined";
 * await payments.collect({ orderId: "ord_1", amount: { amountMinor: 500, currency: "AED" } });
 */
export class MemoryCardPaymentDriver implements CardPayment {
  /** Whether a reader (or this phone) answers. */
  isReachable = true;

  /** Whether this phone supports Tap to Pay. */
  isTapToPaySupported = true;

  /** How the next collect ends when the amounts agree. */
  outcome: Exclude<CardPaymentOutcome, "amount_changed"> = "succeeded";

  /** The amount "the server" asks for; null: the amount the desk shows. */
  serverAmount: MinorMoney | null = null;

  /** The requests collected so far, in order. */
  readonly collected: CardPaymentRequest[] = [];

  /** Whether a collect is running (it never is, in memory, once `collect` resolves). */
  isCollecting = false;

  /** `isTapToPaySupported` while reachable. */
  async supportsTapToPay(): Promise<CapabilityResult<boolean>> {
    if (!this.isReachable) return refuse(PeripheralCapability.CardTerminal, "unavailable");
    return { ok: true, data: this.isTapToPaySupported };
  }

  /** Connects "this phone" while reachable and supported. */
  async connectTapToPay(): Promise<CapabilityResult<PairedTerminal>> {
    if (!this.isReachable || !this.isTapToPaySupported)
      return refuse(PeripheralCapability.CardTerminal, "unavailable");
    return {
      ok: true,
      data: { terminalId: "tap_to_pay", provider: "memory", state: TerminalState.Ready },
    };
  }

  /** Answers `outcome`, or `amount_changed` when `serverAmount` differs from the request's amount. */
  async collect(request: CardPaymentRequest): Promise<CapabilityResult<CollectedPayment>> {
    if (!this.isReachable) return refuse(PeripheralCapability.CardTerminal, "unavailable");
    const amount = this.serverAmount ?? request.amount;
    if (
      amount.amountMinor !== request.amount.amountMinor ||
      amount.currency !== request.amount.currency
    )
      return {
        ok: true,
        data: {
          paymentId: "",
          amount: { amountMinor: amount.amountMinor, currency: amount.currency },
          outcome: "amount_changed",
        },
      };
    this.collected.push({
      orderId: request.orderId,
      amount: { amountMinor: request.amount.amountMinor, currency: request.amount.currency },
    });
    return {
      ok: true,
      data: {
        paymentId: `pi_memory_${this.collected.length}`,
        amount: { amountMinor: amount.amountMinor, currency: amount.currency },
        outcome: this.outcome,
      },
    };
  }

  /** Stops a running collect; succeeds when none runs. */
  async cancel(): Promise<CapabilityResult> {
    this.isCollecting = false;
    return { ok: true, data: undefined };
  }
}
