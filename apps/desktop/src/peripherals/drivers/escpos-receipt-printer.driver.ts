// Academorix file contract:
// Purpose: `EscposReceiptPrinterDriver`, the `ReceiptPrinter` driver of Electron main (`receiptPrinter.driver: "escpos"`):
//          it sends ESC/POS bytes to the desk's printer, a network printer on a raw printing port (`tcp://<host>:9100`)
//          or a printer device (`/dev/usb/lp0` on Linux, `\\<host>\<printer>` on Windows), and pulses the drawer wired
//          to it. Copied from Stackra and changed to `implements ReceiptPrinter` with a zod config (see apps/desktop/NOTICE).
// Boundary: main only, through `sendToPrinter` and an injected `PrinterIo`; no native module (a USB printer on macOS
//           needs a network address). A config that fails `desktopPrinterConfigSchema` refuses every call. A refused
//           connection, a timeout or a missing device resolves `unavailable`; `EACCES` / `EPERM` `permission_denied`.
//           Receipt text goes through `escposReceiptJob` (printable ASCII, or the raster), so no line carries a command.
//           Built only by `createPeripherals`, which hands it out only while the academy's switch and the desk's are on.
// Runtime: Electron main process.
// Governing contract: ACA-2792; Stackra ADR 0253 decisions 2 to 4, ADR 0250 decision 3.

import type {
  CapabilityResult,
  DrawerPin,
  PrintedReceipt,
  Receipt,
  ReceiptPrinter,
} from "@academorix/peripherals";
import { escposDrawerKick, escposReceiptJob } from "@academorix/peripherals/drivers";

import { printerRefusal } from "../functions/printer-refusal.function.ts";
import { sendToPrinter } from "../functions/send-to-printer.function.ts";
import { desktopPrinterConfigSchema } from "../schemas/desktop-printer-config.schema.ts";
import type { PrinterIo } from "../types/printer-io.type.ts";

/**
 * An ESC/POS receipt printer reached from main.
 *
 * @example
 * const printer = new EscposReceiptPrinterDriver(devices.receiptPrinter, nodePrinterIo);
 * await printer.print({ orderId: "pay_1", lines: ["Total AED 120.00"] }); // { ok: true, data: { printer: "tcp://10.0.0.21:9100", orderId: "pay_1" } }
 */
export class EscposReceiptPrinterDriver implements ReceiptPrinter {
  /** The printer's address; null when the config failed its schema (every call refuses). */
  private readonly address: string | null;

  /** How main reaches the printer. */
  private readonly io: PrinterIo;

  /**
   * @param config - the desk's receipt printer settings (`deviceConfigsSchema`'s `receiptPrinter`).
   * @param io - the TCP and device port.
   */
  constructor(config: unknown, io: PrinterIo) {
    const parsed = desktopPrinterConfigSchema.safeParse(config);
    this.address = parsed.success ? parsed.data.address : null;
    this.io = io;
  }

  /** Opens the connection or the device and sends nothing. */
  async probe(): Promise<CapabilityResult> {
    const sent = await this.send(new Uint8Array(0));
    return sent.ok ? { ok: true, data: undefined } : sent;
  }

  /** Prints the receipt (its raster when given, its lines otherwise) and cuts. */
  async print(receipt: Receipt): Promise<CapabilityResult<PrintedReceipt>> {
    const sent = await this.send(escposReceiptJob(receipt));
    if (!sent.ok) return sent;
    return { ok: true, data: { printer: sent.data, orderId: receipt.orderId } };
  }

  /** Pulses the drawer connector on `pin`. */
  async kickDrawer(pin: DrawerPin): Promise<CapabilityResult> {
    const sent = await this.send(escposDrawerKick(pin));
    return sent.ok ? { ok: true, data: undefined } : sent;
  }

  /** Sends `bytes` to the configured address; answers the address that took them. */
  private async send(bytes: Uint8Array): Promise<CapabilityResult<string>> {
    const address = this.address;
    if (address === null) return printerRefusal(null);
    try {
      await sendToPrinter(address, bytes, this.io);
      return { ok: true, data: address };
    } catch (error) {
      return printerRefusal(error);
    }
  }
}
