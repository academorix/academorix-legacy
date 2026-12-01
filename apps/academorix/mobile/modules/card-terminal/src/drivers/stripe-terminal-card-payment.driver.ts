/**
 * Purpose: `StripeTerminalCardPaymentDriver`, the `CardPayment` driver `stripe_terminal` on phones and tablets: Tap to
 *          Pay support and connection, and the card collect of a payment our server creates, on the reader the SDK has
 *          connected (a paired Bluetooth reader or this phone).
 * Boundary: the card stays inside Stripe Terminal. `collect` asks our server to start the order's payment
 *           (`DeskTerminalServer.startPayment`, the server reads the amount due), refuses to touch a card when the
 *           server's amount differs from the one the desk shows (`amount_changed`), hands the client secret to the
 *           SDK's collect and confirm and nowhere else, and answers our payment id, the amount and the outcome. It never
 *           retries a collect, never creates an intent itself and never runs offline. A config that is not
 *           `stripe_terminal`, a request that fails its check, no module, no connected reader, a server refusal or an
 *           SDK error that says nothing about the card is `unavailable` on `card_terminal`; a refused permission is
 *           `permission_denied`. The module is injected. Not certified on a device.
 * Runtime: isomorphic (the module exists in the card terminal's dev build only)
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal; payments come from our server);
 *                     ADR 0052 (rewritten from Stackra native-card-terminal `NativeStripeTerminalBridgeDriver`, now
 *                     `implements CardPayment`, see NOTICE).
 */
import {
  cardTerminalConfigSchema,
  minorMoneySchema,
  PeripheralCapability,
  type CapabilityResult,
  type CardPayment,
  type CardPaymentRequest,
  type CollectedPayment,
  type PairedTerminal,
} from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import { connectTapToPay } from "../functions/connect-tap-to-pay.function";
import { paymentOutcome } from "../functions/payment-outcome.function";
import { prepareCardTerminal } from "../functions/prepare-card-terminal.function";
import { sdkRefusal } from "../functions/sdk-refusal.function";
import type { CardTerminalNativeModule } from "../types/card-terminal-native-module.type";
import type { DeskTerminalServer } from "../types/desk-terminal-server.type";
import type { DevicePermissions } from "../types/device-permissions.type";
import type { StartedTerminalPayment } from "../types/started-terminal-payment.type";

/** An order id as our server mints it (`ord_…`). */
const ORDER_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The refusal of every call no reader can honour (a new value each time). */
const refused = () => refuse(PeripheralCapability.CardTerminal, "unavailable");

/**
 * Card payments on the connected Stripe reader.
 *
 * @example
 * const payments = new StripeTerminalCardPaymentDriver(devices.cardTerminal, module, server, permissions);
 * await payments.collect({ orderId: "ord_1", amount: { amountMinor: 50_000, currency: "GBP" } });
 */
export class StripeTerminalCardPaymentDriver implements CardPayment {
  /** Whether the desk's config names this driver. */
  private readonly isConfigured: boolean;

  /** The `DeskCardTerminal` module; null in a build without it. */
  private readonly module: CardTerminalNativeModule | null;

  /** Our server: connection tokens, the location and the payment. */
  private readonly server: DeskTerminalServer;

  /** The phone's permission prompts. */
  private readonly permissions: DevicePermissions;

  /** Whether a collect is running (so `cancel` knows there is something to stop). */
  private isCollecting = false;

  /**
   * @param config - the desk's card terminal settings (`deviceConfigsSchema`'s `cardTerminal`).
   * @param module - the `DeskCardTerminal` Expo module, or null.
   * @param server - our server, bound to the api hooks by the desk hardware home.
   * @param permissions - the phone's permission prompts.
   */
  constructor(
    config: unknown,
    module: CardTerminalNativeModule | null,
    server: DeskTerminalServer,
    permissions: DevicePermissions,
  ) {
    const parsed = cardTerminalConfigSchema.safeParse(config);
    this.isConfigured = parsed.success && parsed.data.driver === "stripe_terminal";
    this.module = module;
    this.server = server;
    this.permissions = permissions;
  }

  /** Whether this phone supports Tap to Pay, as the SDK answers. */
  async supportsTapToPay(): Promise<CapabilityResult<boolean>> {
    if (!this.isConfigured) return refused();
    const ready = await prepareCardTerminal(this.module, this.server);
    if (ready === null) return refused();
    const answer = await ready.supportsTapToPay();
    if (answer.supported !== undefined) return { ok: true, data: answer.supported };
    return answer.error === undefined ? refused() : sdkRefusal(answer.error);
  }

  /** Connects this phone as the reader (location permission first). */
  async connectTapToPay(): Promise<CapabilityResult<PairedTerminal>> {
    if (!this.isConfigured) return refused();
    return connectTapToPay(this.module, this.server, this.permissions);
  }

  /** Starts the order's payment on our server and takes the card for it on the connected reader. */
  async collect(request: CardPaymentRequest): Promise<CapabilityResult<CollectedPayment>> {
    const amount = minorMoneySchema.safeParse(request.amount);
    if (!this.isConfigured || !ORDER_ID.test(request.orderId) || !amount.success) return refused();
    const ready = await prepareCardTerminal(this.module, this.server);
    if (ready === null || (await ready.connectedReader()) === null) return refused();
    let started: StartedTerminalPayment;
    try {
      started = await this.server.startPayment(request.orderId);
    } catch {
      return refused();
    }
    const asked = { amountMinor: started.amount.amountMinor, currency: started.amount.currency };
    if (asked.amountMinor !== amount.data.amountMinor || asked.currency !== amount.data.currency)
      return {
        ok: true,
        data: { paymentId: started.paymentId, amount: asked, outcome: "amount_changed" },
      };
    this.isCollecting = true;
    try {
      const answer = await ready.collectAndConfirm(started.clientSecret);
      const outcome = paymentOutcome(answer);
      if (outcome === null)
        return answer.error === undefined ? refused() : sdkRefusal(answer.error);
      return { ok: true, data: { paymentId: started.paymentId, amount: asked, outcome } };
    } finally {
      this.isCollecting = false;
    }
  }

  /** Stops a running collect; succeeds when none runs. */
  async cancel(): Promise<CapabilityResult> {
    if (!this.isCollecting || this.module === null) return { ok: true, data: undefined };
    const answer = await this.module.cancelCollect();
    return answer.error === undefined ? { ok: true, data: undefined } : refused();
  }
}
