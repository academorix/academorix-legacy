/**
 * Purpose: `ReceiptPrinterNativeModule`, the `DeskReceiptPrinter` Expo module of this folder (`ios/`, `android/`): the
 *          printer's raw status, text printing, raster printing and the drawer pulse, each a thin pass-through to the
 *          named vendor's SDK.
 * Boundary: a type only. The module maps nothing: the status is the SDK's own number, read by the TypeScript driver
 *           through the vendor's `printerReady` codes, and a vendor the build does not link rejects. Lines cross as
 *           printable ASCII text and a raster as its packed 1-bit rows in base64; there is no raw-command call, so no
 *           byte a caller chose can reach the printer as a command. `target` is the vendor SDK's target string (empty
 *           for a built-in printer).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer
 *                     `src/core/types/receipt-printer-native-module.type.ts`, plus `printRaster`, see NOTICE).
 */

/** The `DeskReceiptPrinter` Expo module. */
export interface ReceiptPrinterNativeModule {
  /** The printer's status, exactly as the vendor SDK returns it; rejects when the printer cannot be reached. */
  readonly status: (vendor: string, target: string) => Promise<number>;

  /** Prints the lines as text in the SDK's default font, feeds, and cuts where the model has a cutter. */
  readonly printLines: (vendor: string, target: string, lines: readonly string[]) => Promise<void>;

  /**
   * Prints a 1-bit image dot for dot (an Arabic receipt): `data` is the base64 of the packed rows, eight dots to a
   * byte, most significant bit first, a set bit black; then feeds and cuts.
   */
  readonly printRaster: (
    vendor: string,
    target: string,
    width: number,
    height: number,
    data: string,
  ) => Promise<void>;

  /** Pulses the drawer wired to the printer on `pin` (2 or 5); a built-in drawer port ignores the pin. */
  readonly kickDrawer: (vendor: string, target: string, pin: number) => Promise<void>;
}
