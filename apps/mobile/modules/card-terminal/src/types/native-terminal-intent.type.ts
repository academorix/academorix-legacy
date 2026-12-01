/**
 * Purpose: `NativeTerminalIntent`, a payment intent as the `DeskCardTerminal` module answers it after a collect and
 *          confirm: its id and the SDK's status name.
 * Boundary: a type only: an id and a status, never card data (the module returns nothing else).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal); ADR 0052 (Stackra's
 *                     `StripeBridgeIntent`, re-stated, see NOTICE).
 */

/** A confirmed (or not) intent. */
export interface NativeTerminalIntent {
  readonly id: string;
  /** The SDK's status (`requiresCapture`, `SUCCEEDED`); `sdkName` reads it. */
  readonly status: string;
}
