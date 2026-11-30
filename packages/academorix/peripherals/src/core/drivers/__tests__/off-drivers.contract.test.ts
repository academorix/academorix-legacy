import { describe, expect, it } from "vitest";

import { portContractCases } from "../../../testing/port-contract-cases.function";
import { MemoryBarcodeScannerDriver } from "../memory-barcode-scanner.driver";
import { MemoryCardPaymentDriver } from "../memory-card-payment.driver";
import { MemoryCardTerminalDriver } from "../memory-card-terminal.driver";
import { MemoryCashDrawerDriver } from "../memory-cash-drawer.driver";
import { MemoryCustomerDisplayDriver } from "../memory-customer-display.driver";
import { MemoryLabelPrinterDriver } from "../memory-label-printer.driver";
import { MemoryReceiptPrinterDriver } from "../memory-receipt-printer.driver";
import { OffBarcodeScannerDriver } from "../off-barcode-scanner.driver";
import { OffCardPaymentDriver } from "../off-card-payment.driver";
import { OffCardTerminalDriver } from "../off-card-terminal.driver";
import { OffCashDrawerDriver } from "../off-cash-drawer.driver";
import { OffCustomerDisplayDriver } from "../off-customer-display.driver";
import { OffLabelPrinterDriver } from "../off-label-printer.driver";
import { OffReceiptPrinterDriver } from "../off-receipt-printer.driver";

describe("a switched-off device refuses as an absent one (the shared port test, off drivers)", () => {
  const cases = portContractCases({
    receiptPrinter: {
      make: () => new MemoryReceiptPrinterDriver(),
      makeAbsent: () => new OffReceiptPrinterDriver(),
    },
    labelPrinter: {
      make: () => new MemoryLabelPrinterDriver(),
      makeAbsent: () => new OffLabelPrinterDriver(),
    },
    cashDrawer: {
      make: () => new MemoryCashDrawerDriver(),
      makeAbsent: () => new OffCashDrawerDriver(),
    },
    barcodeScanner: {
      make: () => {
        const driver = new MemoryBarcodeScannerDriver();
        return { scanner: driver, emit: (code: string) => driver.emit(code) };
      },
      makeAbsent: () => ({ scanner: new OffBarcodeScannerDriver(), emit: () => undefined }),
    },
    cardTerminal: {
      make: () => new MemoryCardTerminalDriver(),
      makeAbsent: () => new OffCardTerminalDriver(),
    },
    cardPayment: {
      make: () => new MemoryCardPaymentDriver(),
      makeAbsent: () => new OffCardPaymentDriver(),
    },
    customerDisplay: {
      make: () => new MemoryCustomerDisplayDriver(),
      makeAbsent: () => new OffCustomerDisplayDriver(),
    },
  });
  it.each(cases)("$name", async ({ run }) => {
    await expect(run()).resolves.toBeUndefined();
  });
});
