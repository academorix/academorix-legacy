/**
 * Purpose: the `./memory` entry of @academorix/peripherals: the memory driver of each port, which records what it was
 *          asked in memory and touches no device.
 * Boundary: names each re-export and declares nothing. Tests and driver homes only (the import check refuses it
 *           elsewhere); `createPeripherals` builds these itself on the memory platform.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra's memory drivers, see NOTICE).
 */
export { MemoryBarcodeScannerDriver } from "../core/drivers/memory-barcode-scanner.driver";
export { MemoryCardPaymentDriver } from "../core/drivers/memory-card-payment.driver";
export { MemoryCardTerminalDriver } from "../core/drivers/memory-card-terminal.driver";
export { MemoryCashDrawerDriver } from "../core/drivers/memory-cash-drawer.driver";
export { MemoryCustomerDisplayDriver } from "../core/drivers/memory-customer-display.driver";
export { MemoryLabelPrinterDriver } from "../core/drivers/memory-label-printer.driver";
export { MemoryReceiptPrinterDriver } from "../core/drivers/memory-receipt-printer.driver";
