/**
 * Purpose: `DeskNativeModules`, the desk Expo modules a phone or tablet build may carry: the receipt printer
 *          (`DeskReceiptPrinter`) and the cash drawer (`DeskCashDrawer`), each null where the build lacks it.
 * Boundary: a type only. `loadNativeModules` fills it on a device; tests hand in recording fakes. Screens never see it:
 *           they hold the ports `createPeripherals` hands out.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (drivers only behind the native side of the platform factory).
 */
import type { CashDrawerNativeModule } from "../../modules/cash-drawer/src/types/cash-drawer-native-module.type";
import type { ReceiptPrinterNativeModule } from "../../modules/receipt-printer/src/types/receipt-printer-native-module.type";

/** The desk Expo modules of this build. */
export interface DeskNativeModules {
  /** The receipt printer module, or null (web, Expo Go, a build made before the module). */
  readonly receiptPrinter: ReceiptPrinterNativeModule | null;

  /** The cash drawer module, or null. */
  readonly cashDrawer: CashDrawerNativeModule | null;
}
