/**
 * Purpose: `RECEIPT_PRINTER_MODULE`, the name this folder's Expo module registers (`Name("DeskReceiptPrinter")` in the
 *          Swift and Kotlin), which the mobile desk hardware home looks up with `requireOptionalNativeModule`.
 * Boundary: data; it must equal the `Name` of `ios/DeskReceiptPrinterModule.swift` and
 *           `android/.../DeskReceiptPrinterModule.kt` (a test reads both).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4; ADR 0052 (Stackra's `RECEIPT_PRINTER_MODULE`, renamed, see NOTICE).
 */

/** The Expo module name. */
export const RECEIPT_PRINTER_MODULE = "DeskReceiptPrinter";
