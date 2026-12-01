/**
 * Purpose: `CASH_DRAWER_VENDORS`, the Sunmi and PAX terminal families with a built-in drawer port and the ready status
 *          of the printer that drives it (Sunmi `updatePrinterState()` 1, PAX NeptuneLite `IPrinter.getStatus()` 0),
 *          from the vendors' public SDK documents.
 * Boundary: frozen data: a vendor SDK's own table, not a business value. Not certified: never checked on a device.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-cash-drawer
 *                     `src/core/constants/cash-drawer-vendors.constant.ts`, see NOTICE).
 */
import type { CashDrawerVendor } from "../types/cash-drawer-vendor.type";

/** The drawer port families, by driver name. */
export const CASH_DRAWER_VENDORS: Readonly<Record<CashDrawerVendor["name"], CashDrawerVendor>> =
  Object.freeze({
    sunmi: Object.freeze({ name: "sunmi", printerReady: Object.freeze([1]) }),
    pax: Object.freeze({ name: "pax", printerReady: Object.freeze([0]) }),
  });
