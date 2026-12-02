/**
 * Purpose: `CashDrawerNativeModule`, the `DeskCashDrawer` Expo module of this folder (`android/`, and an `ios/` half
 *          that links no family): the status of the printer that drives a terminal's drawer port and the drawer pulse,
 *          each a thin pass-through to the named vendor's SDK.
 * Boundary: a type only. The module maps nothing: the status is the SDK's own number, read by the TypeScript driver
 *           through the vendor's `printerReady` codes, and a vendor the build does not link rejects. A pulse is one-way.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-cash-drawer
 *                     `src/core/types/cash-drawer-native-module.type.ts`, see NOTICE).
 */

/** The `DeskCashDrawer` Expo module. */
export interface CashDrawerNativeModule {
  /** The status of the printer that drives the drawer, exactly as the vendor SDK returns it. */
  readonly status: (vendor: string) => Promise<number>;

  /** Pulses the terminal's drawer port. */
  readonly open: (vendor: string) => Promise<void>;
}
