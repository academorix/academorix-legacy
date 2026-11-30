/**
 * Purpose: `StripeTerminalCardTerminalDriver`, the `CardTerminal` driver `stripe_terminal` on phones and tablets: it
 *          pairs a Stripe Bluetooth reader (Stripe Reader M2, BBPOS WisePad 3) by its serial number, or this phone as
 *          a Tap to Pay reader (terminal id `tap_to_pay`), at the Stripe location our server names, and reports ready,
 *          busy or offline.
 * Boundary: pairs and reports only; the payment is `StripeTerminalCardPaymentDriver`'s, over the same module (one SDK,
 *           one connected reader). The module is injected (`requireOptionalNativeModule` in the desk hardware home).
 *           It asks the app's `DevicePermissions` for Bluetooth, then location, before discovery (location before Tap
 *           to Pay), and never asks on its own; a permission refused there or by the SDK is `permission_denied`. A
 *           config that is not `stripe_terminal`, a pairing that fails the h1 schema, another provider, a LAN address,
 *           no module, a location the server will not name, no reader of that serial, or an SDK error is `unavailable`;
 *           all on `card_terminal`. Not certified on a device.
 * Runtime: isomorphic (the module exists in the card terminal's dev build only)
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal; Bluetooth and location prompts);
 *                     ADR 0052 (copied from Stackra native-card-terminal `StripeTerminalCardTerminalDriver`, now
 *                     `implements CardTerminal` with the h1 zod config, see NOTICE).
 */
import {
  cardTerminalConfigSchema,
  PeripheralCapability,
  terminalPairingSchema,
  TerminalState,
  type CapabilityResult,
  type CardTerminal,
  type PairedTerminal,
  type TerminalPairing,
} from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import { STRIPE_TERMINAL } from "../constants/stripe-terminal.constant";
import { connectTapToPay } from "../functions/connect-tap-to-pay.function";
import { prepareCardTerminal } from "../functions/prepare-card-terminal.function";
import { sdkName } from "../functions/sdk-name.function";
import { sdkRefusal } from "../functions/sdk-refusal.function";
import type { CardTerminalNativeModule } from "../types/card-terminal-native-module.type";
import type { DeskTerminalServer } from "../types/desk-terminal-server.type";
import type { DevicePermissions } from "../types/device-permissions.type";
import type { NativeReader } from "../types/native-reader.type";

/** The refusal of every call no reader can honour (a new value each time). */
const refused = () => refuse(PeripheralCapability.CardTerminal, "unavailable");

/** Whether `reader` is this phone acting as the reader. */
const isTapToPay = (reader: NativeReader | null): boolean =>
  reader !== null &&
  STRIPE_TERMINAL.tapToPayDeviceTypes.some((type) => type === sdkName(reader.deviceType));

/**
 * A Stripe reader (or this phone) paired to this desk.
 *
 * @example
 * const terminal = new StripeTerminalCardTerminalDriver(devices.cardTerminal, module, server, permissions);
 * await terminal.pair({ terminalId: "WPC323106000123", provider: "stripe_terminal", address: null });
 */
export class StripeTerminalCardTerminalDriver implements CardTerminal {
  /** Whether the desk's config names this driver. */
  private readonly isConfigured: boolean;

  /** The `DeskCardTerminal` module; null in a build without it. */
  private readonly module: CardTerminalNativeModule | null;

  /** Our server: connection tokens and the location. */
  private readonly server: DeskTerminalServer;

  /** The phone's permission prompts. */
  private readonly permissions: DevicePermissions;

  /** The paired terminal; null when none is paired. */
  private paired: TerminalPairing | null = null;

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

  /** Connects the reader of `pairing.terminalId` (or this phone), replacing any reader paired before. */
  async pair(pairing: TerminalPairing): Promise<CapabilityResult<PairedTerminal>> {
    const checked = terminalPairingSchema.safeParse(pairing);
    if (!this.isConfigured || !checked.success) return refused();
    const { terminalId, provider, address } = checked.data;
    if (provider !== STRIPE_TERMINAL.provider || address !== null) return refused();
    if (terminalId === STRIPE_TERMINAL.tapToPayTerminalId) {
      await this.unpair();
      const connected = await connectTapToPay(this.module, this.server, this.permissions);
      if (connected.ok) this.paired = { terminalId, provider, address: null };
      return connected;
    }
    const ready = await prepareCardTerminal(this.module, this.server);
    if (ready === null) return refused();
    for (const permission of STRIPE_TERMINAL.readerPermissions)
      if ((await this.permissions.request(permission).catch(() => "denied" as const)) !== "granted")
        return refuse(PeripheralCapability.CardTerminal, "permission_denied");
    let locationId: string;
    try {
      locationId = await this.server.locationId();
    } catch {
      return refused();
    }
    await this.unpair();
    const found = await ready.discoverBluetoothReaders(
      STRIPE_TERMINAL.discoveryTimeoutMs,
      terminalId,
    );
    if (found.error !== undefined) return sdkRefusal(found.error);
    if (!(found.readers ?? []).some((reader) => reader.serialNumber === terminalId))
      return refused();
    const connected = await ready.connectBluetoothReader(terminalId, locationId);
    if (connected.error !== undefined) return sdkRefusal(connected.error);
    this.paired = { terminalId, provider, address: null };
    return this.status();
  }

  /** Busy while the reader takes a payment, ready while it is connected, offline once it is not. */
  async status(): Promise<CapabilityResult<PairedTerminal>> {
    if (this.paired === null) return refused();
    const { terminalId, provider } = this.paired;
    const reader = this.module === null ? null : await this.module.connectedReader();
    const isConnected =
      terminalId === STRIPE_TERMINAL.tapToPayTerminalId
        ? isTapToPay(reader)
        : reader !== null && reader.serialNumber === terminalId;
    let state: TerminalState = TerminalState.Offline;
    if (this.module !== null && isConnected) {
      const payment = sdkName(await this.module.paymentStatus());
      state = STRIPE_TERMINAL.busyStatuses.some((status) => status === payment)
        ? TerminalState.Busy
        : TerminalState.Ready;
    }
    return { ok: true, data: { terminalId, provider, state } };
  }

  /** Disconnects the paired reader and forgets it; succeeds when none is paired. */
  async unpair(): Promise<CapabilityResult> {
    if (this.paired !== null) {
      // A reader that already dropped answers with an error; it is forgotten either way.
      if (this.module !== null) await this.module.disconnectReader();
      this.paired = null;
    }
    return { ok: true, data: undefined };
  }
}
