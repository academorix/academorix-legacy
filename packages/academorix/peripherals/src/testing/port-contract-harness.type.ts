/**
 * Purpose: `PortContractHarness`, how the shared port test builds the drivers it checks: for each port, a driver whose
 *          device answers (`make`) and one whose device is missing or switched off (`makeAbsent`); for the scanner,
 *          also a way to make the device scan.
 * Boundary: a type only. A platform passes the ports it has; the memory drivers pass all six. Real-device drivers
 *           (waves h2 and h4) pass a harness over a fake transport, never a real printer or terminal. `desk` is a desk
 *           `createPeripherals` built with the receipt printer on and the cash drawer off, so a platform proves the
 *           drawer cannot open through the printer it hands out.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (one shared test runs every port).
 */
import type { BarcodeScanner } from "../contracts/ports/barcode-scanner.port";
import type { CardPayment } from "../contracts/ports/card-payment.port";
import type { CardTerminal } from "../contracts/ports/card-terminal.port";
import type { CashDrawer } from "../contracts/ports/cash-drawer.port";
import type { CustomerDisplay } from "../contracts/ports/customer-display.port";
import type { LabelPrinter } from "../contracts/ports/label-printer.port";
import type { ReceiptPrinter } from "../contracts/ports/receipt-printer.port";
import type { Peripherals } from "../core/types/peripherals.type";

/** Builds a present and an absent driver of one port. */
interface PortMaker<P> {
  /** A driver whose device answers. */
  make(): P;
  /** A driver whose device is missing or switched off. */
  makeAbsent(): P;
}

/** The drivers under test, by port. */
export interface PortContractHarness {
  readonly receiptPrinter?: PortMaker<ReceiptPrinter>;
  readonly labelPrinter?: PortMaker<LabelPrinter>;
  readonly cashDrawer?: PortMaker<CashDrawer>;
  readonly barcodeScanner?: PortMaker<{
    readonly scanner: BarcodeScanner;
    /** Makes the device scan `code`. */
    readonly emit: (code: string) => void;
  }>;
  readonly cardTerminal?: PortMaker<CardTerminal>;
  /** Card payments (wave h5): `make` collects with the amounts agreeing and the outcome `succeeded`. */
  readonly cardPayment?: PortMaker<CardPayment>;
  readonly customerDisplay?: PortMaker<CustomerDisplay>;
  readonly desk?: {
    /** The ports of a desk whose receipt printer is on and whose cash drawer is switched off. */
    makeDrawerOff(): Pick<Peripherals, "receiptPrinter" | "cashDrawer">;
  };
}
