// Academorix file contract:
// Purpose: `ZplLabelPrinterDriver`, the `LabelPrinter` driver of Electron main (`labelPrinter.driver: "zpl"`): it sends
//          a ZPL label, or a raster label as a ZPL graphic field, to the desk's label printer, a network printer on a
//          raw printing port (`tcp://<host>:9100`) or a printer device. Copied from Stackra and changed to
//          `implements LabelPrinter` with a zod config (see apps/desktop/NOTICE).
// Boundary: main only, through `sendToPrinter`; no native module. A ZPL document (already checked by `labelSchema`: one
//           label of allow-listed label commands) is sent as given with `^PQ` copies before its last `^XZ`; a raster
//           goes through `zplRaster`. A config that fails `desktopPrinterConfigSchema` refuses every call; a refused
//           connection or a timeout resolves `unavailable`; `EACCES` / `EPERM` `permission_denied`.
// Runtime: Electron main process.
// Governing contract: ACA-2792; Stackra ADR 0339 decisions 1, 2 and 5, ADR 0250 decision 3.

import {
  LabelFormat,
  type CapabilityResult,
  type Label,
  type LabelPrinter,
  type PrintedLabel,
} from "@academorix/peripherals";
import { zplRaster } from "@academorix/peripherals/drivers";

import { printerRefusal } from "../functions/printer-refusal.function.ts";
import { sendToPrinter } from "../functions/send-to-printer.function.ts";
import { desktopPrinterConfigSchema } from "../schemas/desktop-printer-config.schema.ts";
import type { PrinterIo } from "../types/printer-io.type.ts";

/** Where the label's last `^XZ` starts (ZPL commands are read without regard to case); -1 when there is none. */
function lastEnd(zpl: string): number {
  let at = -1;
  for (const match of zpl.matchAll(/\^XZ/gi)) at = match.index;
  return at;
}

/** The ZPL of `label`, `copies` times. */
function zplOf(label: Label): string {
  if (label.format === LabelFormat.Raster) return zplRaster(label.raster, label.copies);
  const end = lastEnd(label.zpl);
  if (end === -1) throw new RangeError("a ZPL label ends with ^XZ");
  return `${label.zpl.slice(0, end)}^PQ${label.copies}${label.zpl.slice(end)}`;
}

/**
 * A ZPL label printer reached from main.
 *
 * @example
 * const printer = new ZplLabelPrinterDriver(devices.labelPrinter, nodePrinterIo);
 * await printer.print({ jobId: "kit_12", copies: 2, format: LabelFormat.Zpl, zpl: "^XA^FO20,20^FDKit 12^FS^XZ" });
 */
export class ZplLabelPrinterDriver implements LabelPrinter {
  /** The label printer's address; null when the config failed its schema (every call refuses). */
  private readonly address: string | null;

  /** How main reaches the printer. */
  private readonly io: PrinterIo;

  /**
   * @param config - the desk's label printer settings (`deviceConfigsSchema`'s `labelPrinter`).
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

  /** Prints the label's copies. */
  async print(label: Label): Promise<CapabilityResult<PrintedLabel>> {
    const sent = await this.send(new TextEncoder().encode(zplOf(label)));
    if (!sent.ok) return sent;
    return { ok: true, data: { printer: sent.data, jobId: label.jobId } };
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
