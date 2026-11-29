/**
 * Purpose: `INPUT_LIMITS`, the size limits on what a screen sends a peripheral: Stackra's print bridge limits (order and
 *          job ids up to 64 characters, up to 1000 lines of up to 256 characters, up to 999 copies, ZPL up to 64 KiB,
 *          rasters up to 1 MiB) plus the ones Academorix adds for scans, the customer display and terminal pairing.
 * Boundary: data, read by the input schemas; the desktop Bridge (wave h2) checks renderer input with those schemas, so
 *           a page can never hand main an unbounded job.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model; ADR 0052 (limits copied from Stackra `desktop/bridges/print-*.bridge.ts`,
 *                     see NOTICE).
 */

/** The limits, in characters, items or bytes as named. */
export const INPUT_LIMITS = Object.freeze({
  /** Characters of an order or payment id on a receipt. */
  orderId: 64,
  /** Lines of one receipt. */
  receiptLines: 1000,
  /** Characters of one receipt line. */
  receiptLine: 256,
  /** Dots across an 80 mm receipt raster. */
  receiptRasterWidth: 576,
  /** Characters of a label job id. */
  jobId: 64,
  /** Copies of one label job. */
  copies: 999,
  /** Characters of one ZPL document. */
  zpl: 65_536,
  /** Dots across a raster (a 4-inch label at 300 dpi is 1200). */
  rasterWidth: 2048,
  /** Bytes of one raster (a 4-inch label at 203 dpi is about 50 KB). */
  rasterBytes: 1_048_576,
  /** Characters of one scanned code. */
  scan: 512,
  /** Lines on the customer display. */
  displayLines: 100,
  /** Characters of a customer display line's label. */
  displayLabel: 128,
  /** Characters of the customer display's message. */
  displayMessage: 256,
  /** Characters of a card terminal id. */
  terminalId: 64,
  /** Characters of a printer or terminal address. */
  address: 256,
});
