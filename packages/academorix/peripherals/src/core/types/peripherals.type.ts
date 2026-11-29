/**
 * Purpose: `Peripherals`, what `createPeripherals` hands the app: one port per device, and each device's status.
 * Boundary: a type only. Screens and services hold these ports and nothing else: never a driver, never a native
 *           module (the import check enforces it).
 * Runtime: isomorphic
 * Governing contract: ACA-2792.
 */
import type { BarcodeScanner } from "../../contracts/ports/barcode-scanner.port";
import type { CardPayment } from "../../contracts/ports/card-payment.port";
import type { CardTerminal } from "../../contracts/ports/card-terminal.port";
import type { CashDrawer } from "../../contracts/ports/cash-drawer.port";
import type { CustomerDisplay } from "../../contracts/ports/customer-display.port";
import type { LabelPrinter } from "../../contracts/ports/label-printer.port";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import type { DeviceKey } from "./device-key.type";
import type { DeviceStatus } from "./device-status.type";

/** The desk's peripherals. `cardPayment` takes cards on the card terminal and lives under its switches and status. */
export interface Peripherals {
  readonly receiptPrinter: ReceiptPrinter;
  readonly labelPrinter: LabelPrinter;
  readonly cashDrawer: CashDrawer;
  readonly barcodeScanner: BarcodeScanner;
  readonly cardTerminal: CardTerminal;
  readonly cardPayment: CardPayment;
  readonly customerDisplay: CustomerDisplay;
  /** Why each port is on or refusing. */
  readonly status: Readonly<Record<DeviceKey, DeviceStatus>>;
}
