/**
 * Purpose: `ReceiptPrinterVendor`, one receipt printer vendor family the module drives: its driver name, how its
 *          printer is reached, how the vendor SDK spells a network target, and the SDK status codes that mean ready.
 * Boundary: a type only; the four families are `RECEIPT_PRINTER_VENDORS`. Which families a build links is the config
 *           plugin's `vendors` (`app.plugin.js`), never this type.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer
 *                     `src/core/types/receipt-printer-vendor.type.ts`, see NOTICE).
 */

/** A receipt printer vendor family. */
export interface ReceiptPrinterVendor {
  /** The driver name in `receiptPrinter.driver`, and the vendor name the module takes. */
  readonly name: "epson" | "star" | "sunmi" | "pax";

  /** `network`: a printer at `receiptPrinter.address` (TCP only); `built-in`: the terminal's own printer. */
  readonly reach: "network" | "built-in";

  /** What the vendor SDK puts before a network host (`TCP:` for Epson); empty for a bare host or a built-in printer. */
  readonly targetPrefix: string;

  /** The vendor SDK printer status codes that mean ready; any other code refuses. */
  readonly printerReady: readonly number[];
}
