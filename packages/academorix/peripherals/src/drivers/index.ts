/**
 * Purpose: the `./drivers` entry of @academorix/peripherals, the driver toolkit: the ESC/POS receipt, raster and drawer
 *          encoders, the ZPL raster encoder and the refusal builder, for the desktop drivers in Electron main (wave h2)
 *          and the native drivers (wave h4).
 * Boundary: names each re-export and declares nothing. Driver homes only: a screen or a service never imports it (the
 *           import check refuses it), so printer bytes are only ever built behind the bridge or in a native module.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra's peripherals core, see NOTICE).
 */
export { escposDrawerKick } from "../core/functions/escpos-drawer-kick.function";
export { escposRaster } from "../core/functions/escpos-raster.function";
export { escposReceipt } from "../core/functions/escpos-receipt.function";
export { escposReceiptJob } from "../core/functions/escpos-receipt-job.function";
export { refuse } from "../core/functions/refuse.function";
export { zplRaster } from "../core/functions/zpl-raster.function";
