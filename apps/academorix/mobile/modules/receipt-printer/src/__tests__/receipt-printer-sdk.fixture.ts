/**
 * Purpose: `RECEIPT_PRINTER_STATUS` and `fakeReceiptPrinterModule`, the recorded vendor SDK answers the driver tests
 *          replay for each vendor (ready, out of paper, a fault) and a recording stand-in `DeskReceiptPrinter` module
 *          that answers one of them.
 * Boundary: test only. The codes are transcribed from the vendors' public SDK documents (Epson
 *           `PrinterStatusInfo.online`, Star `hasError` as 0 or 1, Sunmi `updatePrinterState()`, PAX NeptuneLite
 *           `IPrinter.getStatus()`), never recorded from a device. Every call's arguments are kept.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (driver tests with mocked native modules); ADR 0052 (copied from Stackra
 *                     native-receipt-printer `src/core/__tests__/receipt-printer-sdk.fixture.ts`, see NOTICE).
 */
import { vi, type Mock } from "vitest";

import type { ReceiptPrinterNativeModule } from "../types/receipt-printer-native-module.type";

/** The stand-in module: each method as a recording mock. */
export type FakeReceiptPrinterModule = {
  readonly [K in keyof ReceiptPrinterNativeModule]: Mock<ReceiptPrinterNativeModule[K]>;
};

/** Each vendor's statuses; `fault` is Epson offline, Star an error, Sunmi 505 no printer, PAX 4 malfunction. */
export const RECEIPT_PRINTER_STATUS = Object.freeze({
  epson: Object.freeze({ ready: 1, fault: 0 }),
  star: Object.freeze({ ready: 0, fault: 1 }),
  sunmi: Object.freeze({ ready: 1, outOfPaper: 4, fault: 505 }),
  pax: Object.freeze({ ready: 0, outOfPaper: 2, fault: 4 }),
});

/**
 * A stand-in `DeskReceiptPrinter` module whose printer answers `status`.
 *
 * @example
 * const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS.star.ready);
 */
export function fakeReceiptPrinterModule(status: number): FakeReceiptPrinterModule {
  return {
    status: vi.fn<ReceiptPrinterNativeModule["status"]>(async () => status),
    printLines: vi.fn<ReceiptPrinterNativeModule["printLines"]>(async () => undefined),
    printRaster: vi.fn<ReceiptPrinterNativeModule["printRaster"]>(async () => undefined),
    kickDrawer: vi.fn<ReceiptPrinterNativeModule["kickDrawer"]>(async () => undefined),
  };
}
