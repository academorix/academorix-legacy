/**
 * Purpose: `CashDrawerVendor`, one terminal family whose built-in drawer port the module drives: its driver name and
 *          the SDK status codes of the printer that drives the drawer that mean ready.
 * Boundary: a type only; the families are `CASH_DRAWER_VENDORS`. A drawer on an Epson or Star printer is not a family
 *           here: it opens through the receipt printer (`printer_kick`, the h1 core driver).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-cash-drawer
 *                     `src/core/types/cash-drawer-vendor.type.ts`, see NOTICE).
 */

/** A terminal family with a built-in drawer port. */
export interface CashDrawerVendor {
  /** The driver name in `cashDrawer.driver`, and the vendor name the module takes. */
  readonly name: "sunmi" | "pax";

  /** The vendor SDK printer status codes that mean ready; the drawer is driven by that printer. */
  readonly printerReady: readonly number[];
}
