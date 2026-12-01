/**
 * Purpose: `MemoryReceiptPrinterDriver`, the `ReceiptPrinter` driver that prints into memory: the driver of tests and
 *          of local development (`memory` platform only).
 * Boundary: no device is touched. `printed` and `kicks` record each job and each drawer pulse in order, in memory only
 *           (never logged or persisted); a test sets `isPresent = false` to see the refusal a missing printer gives.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/drivers/memory-receipt-printer.driver.ts`, now
 *                     `implements ReceiptPrinter`, see NOTICE).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { DrawerPin } from "../../contracts/types/drawer-pin.type";
import type { PrintedReceipt } from "../../contracts/types/printed-receipt.type";
import type { Receipt } from "../../contracts/types/receipt.type";
import { refuse } from "../functions/refuse.function";

/**
 * A receipt printer in memory.
 *
 * @example
 * const printer = new MemoryReceiptPrinterDriver();
 * await printer.print({ orderId: "pay_1", lines: ["Total 12.00"] }); // { ok: true, data: { printer: "memory", orderId: "pay_1" } }
 * printer.printed; // [{ orderId: "pay_1", lines: ["Total 12.00"] }]
 */
export class MemoryReceiptPrinterDriver implements ReceiptPrinter {
  /** Every receipt printed, in order. */
  readonly printed: Receipt[] = [];

  /** Every drawer pulse, by pin, in order. */
  readonly kicks: DrawerPin[] = [];

  /** Whether the printer answers; false makes every call refuse with `unavailable`. */
  isPresent = true;

  /** Answers while present. */
  async probe(): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
    return { ok: true, data: undefined };
  }

  /** Records the receipt. */
  async print(receipt: Receipt): Promise<CapabilityResult<PrintedReceipt>> {
    if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
    this.printed.push(receipt);
    return { ok: true, data: { printer: "memory", orderId: receipt.orderId } };
  }

  /** Records the pulse. */
  async kickDrawer(pin: DrawerPin): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
    this.kicks.push(pin);
    return { ok: true, data: undefined };
  }
}
