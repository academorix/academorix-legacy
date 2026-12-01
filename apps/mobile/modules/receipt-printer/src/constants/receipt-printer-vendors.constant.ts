/**
 * Purpose: `RECEIPT_PRINTER_VENDORS`, the Epson, Star, Sunmi and PAX receipt printer families: how each is reached,
 *          its SDK's target spelling and its ready status (Epson ePOS `PrinterStatusInfo.online` 1, Star StarXpand
 *          `StarPrinterStatus.hasError` passed as 0 or 1 so 0 is ready, Sunmi `updatePrinterState()` 1, PAX NeptuneLite
 *          `IPrinter.getStatus()` 0), from the vendors' public SDK documents.
 * Boundary: frozen data: a vendor SDK's own table, not a business value. Not certified: read from public documents and
 *           never checked on a device (Stackra's STA-739 certifies nothing for Academorix).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (Epson and Star over TCP only); ADR 0052 (copied from Stackra
 *                     native-receipt-printer `src/core/constants/receipt-printer-vendors.constant.ts`, see NOTICE).
 */
import type { ReceiptPrinterVendor } from "../types/receipt-printer-vendor.type";

/** The receipt printer vendor families, by driver name. */
export const RECEIPT_PRINTER_VENDORS: Readonly<
  Record<ReceiptPrinterVendor["name"], ReceiptPrinterVendor>
> = Object.freeze({
  epson: Object.freeze({
    name: "epson",
    reach: "network",
    targetPrefix: "TCP:",
    printerReady: Object.freeze([1]),
  }),
  star: Object.freeze({
    name: "star",
    reach: "network",
    targetPrefix: "",
    printerReady: Object.freeze([0]),
  }),
  sunmi: Object.freeze({
    name: "sunmi",
    reach: "built-in",
    targetPrefix: "",
    printerReady: Object.freeze([1]),
  }),
  pax: Object.freeze({
    name: "pax",
    reach: "built-in",
    targetPrefix: "",
    printerReady: Object.freeze([0]),
  }),
});
