/**
 * Purpose: `loadNativeModules()`, this build's desk Expo modules, looked up by name with Expo's
 *          `requireOptionalNativeModule` (the Expo 58 binding; Stackra read `globalThis.expo.modules` on Expo 57).
 * Boundary: a lookup only; it calls nothing on a module. On the web, in Expo Go or in a build made before the modules
 *           existed, each is null and every driver refuses. The only place in the app that names a desk module
 *           (the import check's `native-lookup` rule refuses the names anywhere outside a driver home).
 * Runtime: React Native (iOS, Android, web)
 * Governing contract: ACA-2792 wave h4 (port the copy to Expo 58; no screen imports an Expo device module).
 */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { CARD_TERMINAL_MODULE } from "../../modules/card-terminal/src/constants/card-terminal-module.constant";
import type { CardTerminalNativeModule } from "../../modules/card-terminal/src/types/card-terminal-native-module.type";
import { CASH_DRAWER_MODULE } from "../../modules/cash-drawer/src/constants/cash-drawer-module.constant";
import type { CashDrawerNativeModule } from "../../modules/cash-drawer/src/types/cash-drawer-native-module.type";
import { RECEIPT_PRINTER_MODULE } from "../../modules/receipt-printer/src/constants/receipt-printer-module.constant";
import type { ReceiptPrinterNativeModule } from "../../modules/receipt-printer/src/types/receipt-printer-native-module.type";
import type { DeskNativeModules } from "../types/desk-native-modules.type";

/**
 * The desk modules this build carries.
 *
 * @example
 * nativePeripheralsProvider(loadNativeModules());
 */
export function loadNativeModules(): DeskNativeModules {
  if (Platform.OS !== "ios" && Platform.OS !== "android")
    return { receiptPrinter: null, cashDrawer: null, cardTerminal: null };
  return {
    receiptPrinter: requireOptionalNativeModule<ReceiptPrinterNativeModule>(RECEIPT_PRINTER_MODULE),
    cashDrawer: requireOptionalNativeModule<CashDrawerNativeModule>(CASH_DRAWER_MODULE),
    cardTerminal: requireOptionalNativeModule<CardTerminalNativeModule>(CARD_TERMINAL_MODULE),
  };
}
