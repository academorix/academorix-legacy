/**
 * Purpose: `NativeReader`, a card reader as the `DeskCardTerminal` module reports it: its serial number and the SDK's
 *          own name for its device type.
 * Boundary: a type only; the module passes the SDK's values through unmapped (`deviceType` is the iOS enum case name
 *           or the Android enum name), and the TypeScript drivers read them. A serial number is a device id, not
 *           personal data.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5; ADR 0052 (copied from Stackra native-card-terminal
 *                     `src/contracts/types/native-reader.type.ts`, see NOTICE).
 */

/** A discovered or connected reader. */
export interface NativeReader {
  /** The reader's serial number, the `terminalId` it pairs by. */
  readonly serialNumber: string;

  /** The SDK's device type (`stripeM2`, `wisePad3`, `tapToPay`; `STRIPE_M2`, `TAP_TO_PAY_DEVICE`). */
  readonly deviceType: string;
}
