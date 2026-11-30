/**
 * Purpose: the `ReceiptPrinter` port: the desk's thermal receipt printer. It prints a receipt, pulses the cash drawer
 *          wired to it, and answers a probe, each as a `CapabilityResult` that refuses with capability `print` when no
 *          printer answers (or the device is switched off) instead of throwing.
 * Boundary: an interface; a driver `implements ReceiptPrinter` with a zod device config (no container, no DI). Screens
 *           and services reach it only through `createPeripherals`; on the desktop the driver runs in Electron main
 *           behind the local Bridge, on phones in a native module.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/ports/receipt-printer.port.ts`, see NOTICE).
 */
import type { CapabilityResult } from "../types/capability-result.type";
import type { DrawerPin } from "../types/drawer-pin.type";
import type { PrintedReceipt } from "../types/printed-receipt.type";
import type { Receipt } from "../types/receipt.type";

/**
 * The receipt printer.
 *
 * @example
 * const printed = await peripherals.receiptPrinter.print({ orderId, lines: ["Total AED 120.00"] });
 * if (!printed.ok) toast.warning(t(`peripherals.refusal.${printed.error.code}`));
 */
export interface ReceiptPrinter {
  /** Whether a printer answers now; refuses with `unavailable` (or `permission_denied`) otherwise. */
  probe(): Promise<CapabilityResult>;

  /** Prints the receipt (its raster when given, its lines otherwise) and cuts the paper. */
  print(receipt: Receipt): Promise<CapabilityResult<PrintedReceipt>>;

  /** Pulses the drawer wired to the printer's drawer connector on `pin`. */
  kickDrawer(pin: DrawerPin): Promise<CapabilityResult>;
}
