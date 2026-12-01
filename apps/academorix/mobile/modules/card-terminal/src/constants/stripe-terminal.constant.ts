/**
 * Purpose: `STRIPE_TERMINAL`, the fixed facts the Stripe Terminal drivers read: the token event, the provider key a
 *          pairing names, how long Bluetooth discovery runs, the permissions a Bluetooth reader and Tap to Pay ask for,
 *          and the SDK names (normalised by `sdkName`) that mean a refused permission, a reader taking a payment, this
 *          phone as the reader, a cancelled collect or a declined card.
 * Boundary: internal data. The names are the SDK's own enum cases (iOS case names, Android enum names), transcribed
 *           from Stripe's public SDK documents; not certified on a device.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5; ADR 0052 (copied from Stackra native-card-terminal
 *                     `src/native/constants/stripe-terminal.constant.ts`, plus the outcome codes, see NOTICE).
 */

/** The Stripe Terminal facts. */
export const STRIPE_TERMINAL = Object.freeze({
  /** The event the module sends when the SDK asks for a connection token. */
  tokenEvent: "onConnectionTokenRequest",
  /** The provider key a pairing names (`TerminalPairing.provider`). */
  provider: "stripe_terminal",
  /** The terminal id this phone reports as a Tap to Pay reader. */
  tapToPayTerminalId: "tap_to_pay",
  /** How long a Bluetooth discovery runs before it gives up, in milliseconds. */
  discoveryTimeoutMs: 30_000,
  /** What the token relay tells the SDK when the server refused; never the server's own message. */
  tokenFailure: "connection_token_failed",
  /** The permissions a Bluetooth reader needs, asked in this order before discovery. */
  readerPermissions: Object.freeze(["bluetooth", "location"] as const),
  /** The permission Tap to Pay needs, asked before this phone connects as the reader. */
  tapToPayPermission: "location",
  /** SDK error codes that mean a refused or disabled Bluetooth or location permission. */
  permissionCodes: Object.freeze([
    "bluetooth_access_denied",
    "bluetooth_permission_denied",
    "bluetooth_disabled",
    "location_services_disabled",
    "location_permission_denied",
  ]),
  /** SDK error codes of a collect stopped at the desk or by the payer. */
  canceledCodes: Object.freeze(["canceled", "canceled_due_to_integration_error"]),
  /** SDK error codes of a card the issuer or the reader declined: nothing was taken. */
  declinedCodes: Object.freeze([
    "declined_by_stripe_api",
    "declined_by_reader",
    "card_declined",
    "offline_pin_required",
    "online_or_offline_pin_required",
  ]),
  /** SDK payment statuses of a reader taking a payment. */
  busyStatuses: Object.freeze(["waiting_for_input", "processing"]),
  /** SDK device types of this phone acting as the reader. */
  tapToPayDeviceTypes: Object.freeze(["tap_to_pay", "apple_built_in", "tap_to_pay_device"]),
} as const);
