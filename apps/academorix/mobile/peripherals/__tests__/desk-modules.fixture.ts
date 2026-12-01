/**
 * Purpose: `deskModules`, `unreachableDeskModules` and `deskSettings`, what the mobile home's tests build a phone from: recording stand-in desk
 *          Expo modules whose printer and drawer answer a status, and the saved settings of a desk with a Star printer
 *          on the desk's network or a Sunmi terminal, each device switched on or off as asked.
 * Boundary: test only; no native module runs.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (tests with mocked native modules).
 */
import {
  fakeCashDrawerModule,
  type FakeCashDrawerModule,
} from "../../modules/cash-drawer/src/__tests__/cash-drawer-sdk.fixture";
import {
  fakeReceiptPrinterModule,
  type FakeReceiptPrinterModule,
} from "../../modules/receipt-printer/src/__tests__/receipt-printer-sdk.fixture";

/** Recording stand-ins of both desk modules. */
export interface FakeDeskModules {
  readonly receiptPrinter: FakeReceiptPrinterModule;
  readonly cashDrawer: FakeCashDrawerModule;
}

/**
 * Both desk modules, answering `printerStatus` and `drawerStatus`.
 *
 * @example
 * const modules = deskModules(0, 1); // a ready Star printer, a ready Sunmi drawer
 */
export function deskModules(printerStatus: number, drawerStatus: number): FakeDeskModules {
  return {
    receiptPrinter: fakeReceiptPrinterModule(printerStatus),
    cashDrawer: fakeCashDrawerModule(drawerStatus),
  };
}

/**
 * Both desk modules of a desk whose printer and drawer do not answer: every call rejects, as an SDK does when no
 * device is on the network or the terminal has no printer.
 *
 * @example
 * const modules = unreachableDeskModules();
 */
export function unreachableDeskModules(): FakeDeskModules {
  const modules = deskModules(0, 0);
  const gone = new Error("no route to host");
  modules.receiptPrinter.status.mockRejectedValue(gone);
  modules.receiptPrinter.printLines.mockRejectedValue(gone);
  modules.receiptPrinter.printRaster.mockRejectedValue(gone);
  modules.receiptPrinter.kickDrawer.mockRejectedValue(gone);
  modules.cashDrawer.status.mockRejectedValue(gone);
  modules.cashDrawer.open.mockRejectedValue(gone);
  return modules;
}

/** The saved settings of a desk: a Star printer on 192.168.1.20, a drawer on its pin 2 (`printer_kick`) or a terminal's port. */
export function deskSettings(options: {
  readonly printer: boolean;
  readonly drawer: boolean;
  readonly drawerDriver?: "printer_kick" | "sunmi" | "pax";
  readonly printerDriver?: "star" | "epson" | "sunmi" | "pax" | "escpos";
}) {
  const printerDriver = options.printerDriver ?? "star";
  return {
    receiptPrinter: {
      enabled: options.printer,
      driver: printerDriver,
      address:
        printerDriver === "star" || printerDriver === "epson" || printerDriver === "escpos"
          ? "tcp://192.168.1.20:9100"
          : "",
    },
    cashDrawer: { enabled: options.drawer, driver: options.drawerDriver ?? "printer_kick", pin: 2 },
  };
}
