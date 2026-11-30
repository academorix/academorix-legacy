/**
 * Purpose: `VendorReceiptPrinterDriver`, the `ReceiptPrinter` driver of phones and tablets (`receiptPrinter.driver`
 *          `epson`, `star`, `sunmi` or `pax`): it prints and pulses the drawer through this folder's `DeskReceiptPrinter`
 *          Expo module, an Epson or Star printer on the desk's network or the built-in printer of a Sunmi or PAX
 *          terminal. A receipt with a raster (an Arabic receipt) prints as that 1-bit image; any other prints its lines
 *          as printable ASCII.
 * Boundary: delivers only. Its zod config is the h1 `receiptPrinterConfigSchema`; a config that fails it, a driver that
 *           is not one of the four families, or a network address that is not a private IP refuses every call. Every
 *           receipt is checked with `receiptSchema` before the module sees it, and a raster wider than the configured
 *           paper refuses. `print` probes first; `kickDrawer` sends the pulse only (the `printer_kick` drawer probes
 *           before it). No module, a status other than ready, or a rejected call resolves `unavailable` with capability
 *           `print`, never a throw. `printer` in the answer is the vendor's name, never the address. Built only by the
 *           native provider, which `createPeripherals` calls only while the academy's switch and the desk's are on.
 * Runtime: isomorphic (the module exists in an iOS or Android build only)
 * Governing contract: ACA-2792 wave h4 (vendor drivers `implements ReceiptPrinter` with zod configs; the Arabic raster
 *                     path); ADR 0052 (rewritten from Stackra native-receipt-printer `NetworkReceiptPrinterDriver` and
 *                     `BuiltInReceiptPrinterDriver` and their functions, see NOTICE).
 */
import {
  PeripheralCapability,
  receiptPrinterConfigSchema,
  receiptSchema,
  type CapabilityResult,
  type DrawerPin,
  type PrintedReceipt,
  type Receipt,
  type ReceiptPrinter,
} from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import { RECEIPT_PRINTER_VENDORS } from "../constants/receipt-printer-vendors.constant";
import { encodeBase64 } from "../functions/encode-base64.function";
import { printableLine } from "../functions/printable-line.function";
import { printerTarget } from "../functions/printer-target.function";
import type { ReceiptPrinterNativeModule } from "../types/receipt-printer-native-module.type";
import type { ReceiptPrinterVendor } from "../types/receipt-printer-vendor.type";

/** The refusal of every call no printer can honour (a new value each time, so no caller shares one). */
const refused = () => refuse(PeripheralCapability.Print, "unavailable");

/** The family, SDK target and paper width a config reaches, or null when it reaches none. */
interface Reach {
  readonly vendor: ReceiptPrinterVendor;
  readonly target: string;
  readonly paperWidthDots: number;
}

/** What `config` reaches. */
function reachOf(config: unknown): Reach | null {
  const parsed = receiptPrinterConfigSchema.safeParse(config);
  if (!parsed.success) return null;
  const { driver, address, paperWidthDots } = parsed.data;
  if (driver !== "epson" && driver !== "star" && driver !== "sunmi" && driver !== "pax")
    return null;
  const vendor = RECEIPT_PRINTER_VENDORS[driver];
  const target = printerTarget(vendor, address);
  return target === undefined ? null : { vendor, target, paperWidthDots };
}

/**
 * A receipt printer reached through the vendor's SDK.
 *
 * @example
 * const printer = new VendorReceiptPrinterDriver(devices.receiptPrinter, receiptPrinterModule);
 * await printer.print({ orderId: "pay_1", lines: ["Total AED 120.00"] }); // { ok: true, data: { printer: "star", orderId: "pay_1" } }
 */
export class VendorReceiptPrinterDriver implements ReceiptPrinter {
  /** What the config reaches; null refuses every call. */
  private readonly reach: Reach | null;

  /** The `DeskReceiptPrinter` module; null in a build without it (web, Expo Go, an older build). */
  private readonly module: ReceiptPrinterNativeModule | null;

  /**
   * @param config - the desk's receipt printer settings (`deviceConfigsSchema`'s `receiptPrinter`).
   * @param module - the `DeskReceiptPrinter` Expo module, or null.
   */
  constructor(config: unknown, module: ReceiptPrinterNativeModule | null) {
    this.reach = reachOf(config);
    this.module = module;
  }

  /** Answers while the printer reports ready. */
  async probe(): Promise<CapabilityResult> {
    return this.ready();
  }

  /** Prints the receipt (its raster when given, its lines as printable ASCII otherwise) and cuts. */
  async print(receipt: Receipt): Promise<CapabilityResult<PrintedReceipt>> {
    const parsed = receiptSchema.safeParse(receipt);
    const { reach, module } = this;
    if (!parsed.success || reach === null || module === null) return refused();
    const raster = parsed.data.raster;
    if (raster !== undefined && raster.width > reach.paperWidthDots) return refused();
    const ready = await this.ready();
    if (!ready.ok) return ready;
    try {
      const { vendor, target } = reach;
      if (raster === undefined)
        await module.printLines(vendor.name, target, parsed.data.lines.map(printableLine));
      else
        await module.printRaster(
          vendor.name,
          target,
          raster.width,
          raster.height,
          encodeBase64(raster.data),
        );
      return { ok: true, data: { printer: vendor.name, orderId: parsed.data.orderId } };
    } catch {
      return refused();
    }
  }

  /** Pulses the drawer connector on `pin`; a built-in drawer port ignores the pin. */
  async kickDrawer(pin: DrawerPin): Promise<CapabilityResult> {
    const { reach, module } = this;
    if (reach === null || module === null || (pin !== 2 && pin !== 5)) return refused();
    try {
      await module.kickDrawer(reach.vendor.name, reach.target, pin);
      return { ok: true, data: undefined };
    } catch {
      return refused();
    }
  }

  /** Whether the printer reports one of its vendor's ready codes now. */
  private async ready(): Promise<CapabilityResult> {
    const { reach, module } = this;
    if (reach === null || module === null) return refused();
    try {
      const status = await module.status(reach.vendor.name, reach.target);
      return reach.vendor.printerReady.includes(status) ? { ok: true, data: undefined } : refused();
    } catch {
      return refused();
    }
  }
}
