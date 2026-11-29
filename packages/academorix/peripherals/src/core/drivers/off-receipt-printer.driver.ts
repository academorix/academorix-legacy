/**
 * Purpose: `OffReceiptPrinterDriver`, the `ReceiptPrinter` of a desk whose printer is switched off, not available on
 *          this platform, or has no driver here yet: every call refuses with `unavailable` (capability `print`).
 * Boundary: no device is touched and nothing is kept. `createPeripherals` hands it out by default, so a receipt can
 *           never print, and a drawer can never open through the printer, until both switches are on.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { PrintedReceipt } from "../../contracts/types/printed-receipt.type";
import { refuse } from "../functions/refuse.function";

/**
 * A receipt printer that is off.
 *
 * @example
 * await new OffReceiptPrinterDriver().print(receipt); // { ok: false, error: { code: "unavailable", capability: "print" } }
 */
export class OffReceiptPrinterDriver implements ReceiptPrinter {
  /** Refuses. */
  async probe(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }

  /** Refuses; the receipt is not kept. */
  async print(): Promise<CapabilityResult<PrintedReceipt>> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }

  /** Refuses; no pulse is sent. */
  async kickDrawer(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }
}
