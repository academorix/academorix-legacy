/**
 * Purpose: `sdkRefusal`, the refusal of a Stripe Terminal SDK error: a refused or disabled Bluetooth or location
 *          permission is `permission_denied`; any other error is `unavailable`; both on `card_terminal`.
 * Boundary: pure. Reads the code only; the SDK's message is never put in a refusal.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5; ADR 0052 (copied from Stackra native-card-terminal
 *                     `src/native/functions/sdk-refusal.function.ts`, on the h1 `card_terminal` capability, see NOTICE).
 */
import { PeripheralCapability, type CapabilityRefusal } from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import { STRIPE_TERMINAL } from "../constants/stripe-terminal.constant";
import type { NativeTerminalError } from "../types/native-terminal-error.type";
import { sdkName } from "./sdk-name.function";

/**
 * The refusal of `error`.
 *
 * @example
 * if (found.error !== undefined) return sdkRefusal(found.error);
 */
export function sdkRefusal(error: NativeTerminalError): {
  readonly ok: false;
  readonly error: CapabilityRefusal;
} {
  const code = sdkName(error.code);
  return refuse(
    PeripheralCapability.CardTerminal,
    STRIPE_TERMINAL.permissionCodes.some((one) => one === code)
      ? "permission_denied"
      : "unavailable",
  );
}
