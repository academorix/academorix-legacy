/**
 * Purpose: `PeripheralCapability`, the capability a peripheral refusal names: `print` (receipt and label printers, and
 *          the cash drawer that opens through a printer), `scanner`, `card_terminal` and `window` (the customer display).
 * Boundary: a frozen value plus the type of the same name. The four codes are the subset of Stackra's
 *           `PlatformCapability` the six ports use; a caller indexes a translation table by them.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra, see NOTICE).
 */

/** The capabilities a peripheral call can be refused for. */
export const PeripheralCapability = Object.freeze({
  /** Printing, and the cash drawer wired to a receipt printer. */
  Print: "print",
  /** The barcode or QR scanner. */
  Scanner: "scanner",
  /** An integrated card terminal paired to the desk. */
  CardTerminal: "card_terminal",
  /** The customer-facing display (a second window or a device). */
  Window: "window",
});

/** One of the codes above. */
export type PeripheralCapability = (typeof PeripheralCapability)[keyof typeof PeripheralCapability];
