import { describe, expect, it } from "vitest";

import { portContractCases } from "../../../testing/port-contract-cases.function";
import { createPeripherals } from "../../functions/create-peripherals.function";
import { deviceConfigsSchema } from "../../schemas/device-configs.schema";
import { MemoryBarcodeScannerDriver } from "../memory-barcode-scanner.driver";
import { MemoryCardPaymentDriver } from "../memory-card-payment.driver";
import { MemoryCardTerminalDriver } from "../memory-card-terminal.driver";
import { MemoryCashDrawerDriver } from "../memory-cash-drawer.driver";
import { MemoryCustomerDisplayDriver } from "../memory-customer-display.driver";
import { MemoryLabelPrinterDriver } from "../memory-label-printer.driver";
import { MemoryReceiptPrinterDriver } from "../memory-receipt-printer.driver";
import { PrinterKickCashDrawerDriver } from "../printer-kick-cash-drawer.driver";

/** A memory driver of each port, present or absent. */
const present = <T extends { isPresent: boolean }>(driver: T, isPresent: boolean): T => {
  driver.isPresent = isPresent;
  return driver;
};

const scanner = (isPresent: boolean) => {
  const driver = present(new MemoryBarcodeScannerDriver(), isPresent);
  return { scanner: driver, emit: (code: string) => driver.emit(code) };
};

const terminal = (isReachable: boolean) => {
  const driver = new MemoryCardTerminalDriver();
  driver.isReachable = isReachable;
  return driver;
};

const payments = (isReachable: boolean) => {
  const driver = new MemoryCardPaymentDriver();
  driver.isReachable = isReachable;
  return driver;
};

describe("the seven ports on the memory drivers (the shared port test)", () => {
  const cases = portContractCases({
    receiptPrinter: {
      make: () => new MemoryReceiptPrinterDriver(),
      makeAbsent: () => present(new MemoryReceiptPrinterDriver(), false),
    },
    labelPrinter: {
      make: () => new MemoryLabelPrinterDriver(),
      makeAbsent: () => present(new MemoryLabelPrinterDriver(), false),
    },
    cashDrawer: {
      make: () => new MemoryCashDrawerDriver(),
      makeAbsent: () => present(new MemoryCashDrawerDriver(), false),
    },
    barcodeScanner: { make: () => scanner(true), makeAbsent: () => scanner(false) },
    cardTerminal: { make: () => terminal(true), makeAbsent: () => terminal(false) },
    cardPayment: { make: () => payments(true), makeAbsent: () => payments(false) },
    customerDisplay: {
      make: () => new MemoryCustomerDisplayDriver(),
      makeAbsent: () => present(new MemoryCustomerDisplayDriver(), false),
    },
  });
  it.each(cases)("$name", async ({ run }) => {
    await expect(run()).resolves.toBeUndefined();
  });
});

describe("the printer_kick drawer on a memory printer (the shared port test)", () => {
  const cases = portContractCases({
    cashDrawer: {
      make: () => new PrinterKickCashDrawerDriver(new MemoryReceiptPrinterDriver(), 2),
      makeAbsent: () =>
        new PrinterKickCashDrawerDriver(present(new MemoryReceiptPrinterDriver(), false), 5),
    },
  });
  it.each(cases)("$name", async ({ run }) => {
    await expect(run()).resolves.toBeUndefined();
  });
});

describe("the drawer of a memory desk opens only through cashDrawer (the shared port test)", () => {
  const devices = deviceConfigsSchema.parse({
    receiptPrinter: { enabled: true, driver: "memory" },
    cashDrawer: { enabled: true, driver: "memory" },
  });
  const cases = portContractCases({
    desk: {
      makeDrawerOff: () =>
        createPeripherals({
          platform: "memory",
          devices,
          academySwitches: { receiptPrinter: true },
          provider: null,
        }),
    },
  });
  it.each(cases)("$name", async ({ run }) => {
    await expect(run()).resolves.toBeUndefined();
  });
});
