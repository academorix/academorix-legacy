/**
 * Purpose: `createPeripherals`, the one platform factory: it hands the app one port per desk device, built by the
 *          running platform's provider (desktop: Electron main behind the local Bridge; native: the Expo modules), by
 *          the memory drivers on the memory platform, or as a refusing port.
 * Boundary: pure wiring; it touches no device. A device is built only when the academy's Ops switch for it is `true`
 *           (the server's answer), this desk's own switch is on, and its driver runs on this platform; otherwise its
 *           port refuses every call with `unavailable` and `status` says why. A memory driver is never built outside
 *           the memory platform. A missing provider method is a refusing port (`no_driver`), never a fallback. A
 *           provider for another platform is a programming error (`TypeError`). The receipt printer it hands out never
 *           pulses the drawer (`DrawerlessReceiptPrinterDriver`): the drawer opens only through `cashDrawer`, so the
 *           drawer's own switches stay the only way to a pulse. Card payments (`cardPayment`) are built under the card
 *           terminal's switches, config and platform, and refuse whenever the card terminal does.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (one factory; an Ops switch per academy per device, off by default; no driver in the web
 *                     console); root AGENTS.md rule 5.
 */
import type { BarcodeScanner } from "../../contracts/ports/barcode-scanner.port";
import type { CardPayment } from "../../contracts/ports/card-payment.port";
import type { CardTerminal } from "../../contracts/ports/card-terminal.port";
import type { CashDrawer } from "../../contracts/ports/cash-drawer.port";
import type { CustomerDisplay } from "../../contracts/ports/customer-display.port";
import type { LabelPrinter } from "../../contracts/ports/label-printer.port";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import { DRIVER_PLATFORMS } from "../constants/driver-platforms.constant";
import { DrawerlessReceiptPrinterDriver } from "../drivers/drawerless-receipt-printer.driver";
import { MemoryBarcodeScannerDriver } from "../drivers/memory-barcode-scanner.driver";
import { MemoryCardPaymentDriver } from "../drivers/memory-card-payment.driver";
import { MemoryCardTerminalDriver } from "../drivers/memory-card-terminal.driver";
import { MemoryCashDrawerDriver } from "../drivers/memory-cash-drawer.driver";
import { MemoryCustomerDisplayDriver } from "../drivers/memory-customer-display.driver";
import { MemoryLabelPrinterDriver } from "../drivers/memory-label-printer.driver";
import { MemoryReceiptPrinterDriver } from "../drivers/memory-receipt-printer.driver";
import { OffBarcodeScannerDriver } from "../drivers/off-barcode-scanner.driver";
import { OffCardPaymentDriver } from "../drivers/off-card-payment.driver";
import { OffCardTerminalDriver } from "../drivers/off-card-terminal.driver";
import { OffCashDrawerDriver } from "../drivers/off-cash-drawer.driver";
import { OffCustomerDisplayDriver } from "../drivers/off-customer-display.driver";
import { OffLabelPrinterDriver } from "../drivers/off-label-printer.driver";
import { OffReceiptPrinterDriver } from "../drivers/off-receipt-printer.driver";
import { PrinterKickCashDrawerDriver } from "../drivers/printer-kick-cash-drawer.driver";
import type { CreatePeripheralsInput } from "../types/create-peripherals-input.type";
import type { DeviceKey } from "../types/device-key.type";
import type { DeviceStatus } from "../types/device-status.type";
import type { Peripherals } from "../types/peripherals.type";

/** A built port and its status. */
interface Built<P> {
  readonly port: P;
  readonly status: DeviceStatus;
}

/** `make()`'s port when the device may be on and a driver exists, else `off` with the reason. */
function build<P>(status: DeviceStatus, off: P, make: () => P | undefined): Built<P> {
  if (status !== "on") return { port: off, status };
  const port = make();
  return port === undefined ? { port: off, status: "no_driver" } : { port, status };
}

/**
 * The desk's peripherals.
 *
 * @example
 * const peripherals = createPeripherals({
 *   platform: "desktop",
 *   devices: deviceConfigsSchema.parse(savedSettings),
 *   academySwitches: me.peripheralSwitches,
 *   provider: desktopPeripheralsProvider,
 * });
 * await peripherals.receiptPrinter.print(receipt); // refuses unless both switches are on
 * await peripherals.cashDrawer.open(); // the only way to the drawer: refuses unless its own switches are on
 * @throws TypeError when the provider is for another platform.
 */
export function createPeripherals(input: CreatePeripheralsInput): Peripherals {
  const { platform, devices, academySwitches, provider } = input;
  if (provider !== null && provider.platform !== platform)
    throw new TypeError(
      `createPeripherals: a ${provider.platform} provider cannot serve the ${platform} platform`,
    );

  /** Whether `device` may be on here, before its driver is built. */
  const decide = (device: DeviceKey): DeviceStatus => {
    if (academySwitches[device] !== true) return "academy_off";
    const config = devices[device];
    if (!config.enabled) return "device_off";
    if (!DRIVER_PLATFORMS[config.driver].includes(platform)) return "wrong_platform";
    return "on";
  };

  const receipt = build<ReceiptPrinter>(
    decide("receiptPrinter"),
    new OffReceiptPrinterDriver(),
    () =>
      devices.receiptPrinter.driver === "memory"
        ? new MemoryReceiptPrinterDriver()
        : provider?.receiptPrinter?.(devices.receiptPrinter),
  );
  const label = build<LabelPrinter>(decide("labelPrinter"), new OffLabelPrinterDriver(), () =>
    devices.labelPrinter.driver === "memory"
      ? new MemoryLabelPrinterDriver()
      : provider?.labelPrinter?.(devices.labelPrinter),
  );
  let drawer = build<CashDrawer>(decide("cashDrawer"), new OffCashDrawerDriver(), () => {
    const config = devices.cashDrawer;
    if (config.driver === "memory") return new MemoryCashDrawerDriver();
    if (config.driver === "printer_kick")
      return new PrinterKickCashDrawerDriver(receipt.port, config.pin);
    return provider?.cashDrawer?.(config);
  });
  if (
    drawer.status === "on" &&
    devices.cashDrawer.driver === "printer_kick" &&
    receipt.status !== "on"
  )
    drawer = { port: new OffCashDrawerDriver(), status: "needs_receipt_printer" };
  const scanner = build<BarcodeScanner>(
    decide("barcodeScanner"),
    new OffBarcodeScannerDriver(),
    () =>
      devices.barcodeScanner.driver === "memory"
        ? new MemoryBarcodeScannerDriver()
        : provider?.barcodeScanner?.(devices.barcodeScanner),
  );
  const terminal = build<CardTerminal>(decide("cardTerminal"), new OffCardTerminalDriver(), () =>
    devices.cardTerminal.driver === "memory"
      ? new MemoryCardTerminalDriver()
      : provider?.cardTerminal?.(devices.cardTerminal),
  );
  const payment = build<CardPayment>(decide("cardTerminal"), new OffCardPaymentDriver(), () =>
    devices.cardTerminal.driver === "memory"
      ? new MemoryCardPaymentDriver()
      : provider?.cardPayment?.(devices.cardTerminal),
  );
  const display = build<CustomerDisplay>(
    decide("customerDisplay"),
    new OffCustomerDisplayDriver(),
    () =>
      devices.customerDisplay.driver === "memory"
        ? new MemoryCustomerDisplayDriver()
        : provider?.customerDisplay?.(devices.customerDisplay),
  );

  return {
    receiptPrinter: new DrawerlessReceiptPrinterDriver(receipt.port),
    labelPrinter: label.port,
    cashDrawer: drawer.port,
    barcodeScanner: scanner.port,
    cardTerminal: terminal.port,
    cardPayment: payment.port,
    customerDisplay: display.port,
    status: Object.freeze({
      receiptPrinter: receipt.status,
      labelPrinter: label.status,
      cashDrawer: drawer.status,
      barcodeScanner: scanner.status,
      cardTerminal: terminal.status,
      customerDisplay: display.status,
    }),
  };
}
