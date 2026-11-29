/**
 * Purpose: `PrinterKickCashDrawerDriver`, the `CashDrawer` driver that opens the drawer through the receipt printer it
 *          is wired to (`printer_kick`): a pulse on the configured pin, only after the printer answers a probe.
 * Boundary: it touches no device itself; it asks the given `ReceiptPrinter`, so it works with whichever printer driver
 *           the platform built (ESC/POS on the desktop, a native module on a phone) and refuses exactly as that
 *           printer does, including the refusing printer of a device that is switched off.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/drivers/printer-kick-cash-drawer.driver.ts`, now
 *                     `implements CashDrawer` with its pin from the zod config, see NOTICE).
 */
import type { CashDrawer } from "../../contracts/ports/cash-drawer.port";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { DrawerPin } from "../../contracts/types/drawer-pin.type";

/**
 * A cash drawer on the printer's drawer connector.
 *
 * @example
 * const drawer = new PrinterKickCashDrawerDriver(printer, 2);
 * await drawer.open(); // the printer pulses pin 2
 */
export class PrinterKickCashDrawerDriver implements CashDrawer {
  /** The printer the drawer is wired to. */
  private readonly printer: ReceiptPrinter;

  /** The connector pin the drawer is on. */
  private readonly pin: DrawerPin;

  /**
   * @param printer - the desk's receipt printer.
   * @param pin - the drawer's connector pin (`cashDrawer.pin`).
   */
  constructor(printer: ReceiptPrinter, pin: DrawerPin) {
    this.printer = printer;
    this.pin = pin;
  }

  /** The printer's probe: the drawer answers when its printer does. */
  async probe(): Promise<CapabilityResult> {
    return this.printer.probe();
  }

  /** Probes the printer, then pulses the pin through it only when it is ready. */
  async open(): Promise<CapabilityResult> {
    const ready = await this.printer.probe();
    if (!ready.ok) return ready;
    return this.printer.kickDrawer(this.pin);
  }
}
