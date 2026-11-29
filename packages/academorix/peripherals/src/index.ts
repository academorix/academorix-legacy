/**
 * Purpose: the `.` entry of @academorix/peripherals, the only one screens and services import: the ports and the
 *          types their calls name, the refusal shape, the zod device configs and input schemas, the scan parsers, the
 *          text guards and the platform factory `createPeripherals`.
 * Boundary: names each re-export and declares nothing. No driver and no encoder is exported here: drivers live behind
 *           `./drivers` and `./memory`, which only driver homes and tests may import (tools/scripts/
 *           check-peripherals-imports.mjs).
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (a local copy of Stackra's peripherals core, see NOTICE).
 */
export { LabelFormat } from "./contracts/enums/label-format.enum";
export { PeripheralCapability } from "./contracts/enums/peripheral-capability.enum";
export { TerminalState } from "./contracts/enums/terminal-state.enum";
export type { BarcodeScanner } from "./contracts/ports/barcode-scanner.port";
export type { CardPayment } from "./contracts/ports/card-payment.port";
export type { CardTerminal } from "./contracts/ports/card-terminal.port";
export type { CashDrawer } from "./contracts/ports/cash-drawer.port";
export type { CustomerDisplay } from "./contracts/ports/customer-display.port";
export type { LabelPrinter } from "./contracts/ports/label-printer.port";
export type { ReceiptPrinter } from "./contracts/ports/receipt-printer.port";
export type { CapabilityRefusal } from "./contracts/types/capability-refusal.type";
export type { CapabilityResult } from "./contracts/types/capability-result.type";
export type { CardPaymentRequest } from "./contracts/types/card-payment-request.type";
export type {
  CardPaymentOutcome,
  CollectedPayment,
} from "./contracts/types/collected-payment.type";
export type { CustomerDisplayLine } from "./contracts/types/customer-display-line.type";
export type { CustomerDisplayView } from "./contracts/types/customer-display-view.type";
export type { DrawerPin } from "./contracts/types/drawer-pin.type";
export type { Label } from "./contracts/types/label.type";
export type { MinorMoney } from "./contracts/types/minor-money.type";
export type { PairedTerminal } from "./contracts/types/paired-terminal.type";
export type { PrintedLabel } from "./contracts/types/printed-label.type";
export type { PrintedReceipt } from "./contracts/types/printed-receipt.type";
export type { RasterImage } from "./contracts/types/raster-image.type";
export type { Receipt } from "./contracts/types/receipt.type";
export type { TerminalPairing } from "./contracts/types/terminal-pairing.type";
export { DEVICE_KEYS } from "./core/constants/device-keys.constant";
export { DRIVER_PLATFORMS } from "./core/constants/driver-platforms.constant";
export { INPUT_LIMITS } from "./core/constants/input-limits.constant";
export { EmbeddedValue } from "./core/enums/embedded-value.enum";
export { containsCardNumber } from "./core/functions/contains-card-number.function";
export { createPeripherals } from "./core/functions/create-peripherals.function";
export { gs1CheckDigit } from "./core/functions/gs1-check-digit.function";
export { hasControlCharacter } from "./core/functions/has-control-character.function";
export { isEscposText } from "./core/functions/is-escpos-text.function";
export { parseEmbeddedBarcode } from "./core/functions/parse-embedded-barcode.function";
export { parseGs1ElementString } from "./core/functions/parse-gs1-element-string.function";
export { barcodeScannerConfigSchema } from "./core/schemas/barcode-scanner-config.schema";
export { cardTerminalConfigSchema } from "./core/schemas/card-terminal-config.schema";
export { cashDrawerConfigSchema } from "./core/schemas/cash-drawer-config.schema";
export { customerDisplayConfigSchema } from "./core/schemas/customer-display-config.schema";
export { customerDisplayViewSchema } from "./core/schemas/customer-display-view.schema";
export { deviceConfigsSchema } from "./core/schemas/device-configs.schema";
export { labelPrinterConfigSchema } from "./core/schemas/label-printer-config.schema";
export { labelSchema } from "./core/schemas/label.schema";
export { minorMoneySchema } from "./core/schemas/minor-money.schema";
export { printerAddressSchema } from "./core/schemas/printer-address.schema";
export { rasterImageSchema } from "./core/schemas/raster-image.schema";
export { receiptPrinterConfigSchema } from "./core/schemas/receipt-printer-config.schema";
export { receiptSchema } from "./core/schemas/receipt.schema";
export { scannedCodeSchema } from "./core/schemas/scanned-code.schema";
export { terminalPairingSchema } from "./core/schemas/terminal-pairing.schema";
export type { AcademySwitches } from "./core/types/academy-switches.type";
export type { CreatePeripheralsInput } from "./core/types/create-peripherals-input.type";
export type { DeviceConfigs } from "./core/types/device-configs.type";
export type { DeviceDriver } from "./core/types/device-driver.type";
export type { DeviceKey } from "./core/types/device-key.type";
export type { DeviceStatus } from "./core/types/device-status.type";
export type { EmbeddedBarcode } from "./core/types/embedded-barcode.type";
export type { EmbeddedBarcodeLayout } from "./core/types/embedded-barcode-layout.type";
export type { Gs1ElementString } from "./core/types/gs1-element-string.type";
export type { Peripherals } from "./core/types/peripherals.type";
export type { PeripheralsPlatform } from "./core/types/peripherals-platform.type";
export type { PeripheralsProvider } from "./core/types/peripherals-provider.type";
