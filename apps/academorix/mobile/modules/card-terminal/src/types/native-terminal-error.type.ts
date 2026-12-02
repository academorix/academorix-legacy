/**
 * Purpose: `NativeTerminalError`, an error as the `DeskCardTerminal` module passes it from Stripe Terminal's SDK: the
 *          SDK's own code (iOS case name or Android enum name) and its message.
 * Boundary: a type only; never card data. The drivers read the code only (`sdkName`, `sdkRefusal`); the message is
 *           never shown, logged or put in a refusal.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5; ADR 0052 (Stackra's `StripeBridgeError` of `@stackra/payments`, re-stated here
 *                     so no payments package is pulled, see NOTICE).
 */

/** An SDK error. */
export interface NativeTerminalError {
  readonly code: string;
  readonly message?: string;
}
