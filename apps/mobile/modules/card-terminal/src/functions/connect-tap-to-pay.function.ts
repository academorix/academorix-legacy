/**
 * Purpose: `connectTapToPay`, which connects this phone as the desk's reader (Tap to Pay) at the academy's Stripe
 *          location: it asks for the location permission first, then the server for the location, then the SDK.
 * Boundary: shared by both Stripe Terminal drivers (the SDK keeps one connected reader). A refused permission is
 *           `permission_denied`; no module, a location the server will not name, or an SDK error is `unavailable`
 *           (`sdkRefusal`); all on `card_terminal`. Answers the reader's id, provider and state only.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (location prompt before Tap to Pay); ADR 0052 (the `connectTapToPay` of
 *                     Stackra's `NativeStripeTerminalBridgeDriver`, see NOTICE).
 */
import {
  PeripheralCapability,
  TerminalState,
  type CapabilityResult,
  type PairedTerminal,
} from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import { STRIPE_TERMINAL } from "../constants/stripe-terminal.constant";
import type { CardTerminalNativeModule } from "../types/card-terminal-native-module.type";
import type { DeskTerminalServer } from "../types/desk-terminal-server.type";
import type { DevicePermissions } from "../types/device-permissions.type";
import { prepareCardTerminal } from "./prepare-card-terminal.function";
import { sdkRefusal } from "./sdk-refusal.function";

/**
 * This phone, connected as the desk's reader.
 *
 * @example
 * const connected = await connectTapToPay(module, server, permissions);
 * if (connected.ok) connected.data; // { terminalId: "tap_to_pay", provider: "stripe_terminal", state: "ready" }
 */
export async function connectTapToPay(
  module: CardTerminalNativeModule | null,
  server: DeskTerminalServer,
  permissions: DevicePermissions,
): Promise<CapabilityResult<PairedTerminal>> {
  const ready = await prepareCardTerminal(module, server);
  if (ready === null) return refuse(PeripheralCapability.CardTerminal, "unavailable");
  const answer = await permissions
    .request(STRIPE_TERMINAL.tapToPayPermission)
    .catch(() => "denied" as const);
  if (answer !== "granted") return refuse(PeripheralCapability.CardTerminal, "permission_denied");
  let locationId: string;
  try {
    locationId = await server.locationId();
  } catch {
    return refuse(PeripheralCapability.CardTerminal, "unavailable");
  }
  const connected = await ready.connectTapToPay(locationId);
  if (connected.error !== undefined) return sdkRefusal(connected.error);
  return {
    ok: true,
    data: {
      terminalId: STRIPE_TERMINAL.tapToPayTerminalId,
      provider: STRIPE_TERMINAL.provider,
      state: TerminalState.Ready,
    },
  };
}
