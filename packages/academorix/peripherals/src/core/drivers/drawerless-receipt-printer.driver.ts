/**
 * Purpose: `DrawerlessReceiptPrinterDriver`, the receipt printer `createPeripherals` hands the app: it prints and probes
 *          through the desk's printer driver, and refuses every drawer pulse, so the cash drawer opens only through
 *          `peripherals.cashDrawer`, which checks the drawer's own switches.
 * Boundary: a wrapper; it touches no device itself. `kickDrawer` resolves the refusal of capability `print` without
 *           reaching the printer. The `printer_kick` drawer holds the unwrapped printer, so the academy's drawer switch
 *           and the desk's drawer switch stay the only way to a pulse.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (the cash drawer never opens without the academy's consent).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { PrintedReceipt } from "../../contracts/types/printed-receipt.type";
import type { Receipt } from "../../contracts/types/receipt.type";
import { refuse } from "../functions/refuse.function";

/**
 * A receipt printer that never pulses the drawer.
 *
 * @example
 * const printer = new DrawerlessReceiptPrinterDriver(escposPrinter);
 * await printer.print(receipt); // prints through escposPrinter
 * await printer.kickDrawer(2); // { ok: false, error: { code: "unavailable", capability: "print" } }
 */
export class DrawerlessReceiptPrinterDriver implements ReceiptPrinter {
  /** The desk's printer driver. */
  private readonly printer: ReceiptPrinter;

  /**
   * @param printer - the printer driver the platform built (or the refusing printer of a device that is off).
   */
  constructor(printer: ReceiptPrinter) {
    this.printer = printer;
  }

  /** The printer's probe. */
  async probe(): Promise<CapabilityResult> {
    return this.printer.probe();
  }

  /** Prints through the printer. */
  async print(receipt: Receipt): Promise<CapabilityResult<PrintedReceipt>> {
    return this.printer.print(receipt);
  }

  /** Refuses; no pulse reaches the printer. The drawer opens through `peripherals.cashDrawer` only. */
  async kickDrawer(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }
}
