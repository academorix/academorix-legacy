/**
 * Purpose: `CASH_DRAWER_MODULE`, the name this folder's Expo module registers (`Name("DeskCashDrawer")` in the Swift
 *          and Kotlin), which the mobile desk hardware home looks up with `requireOptionalNativeModule`.
 * Boundary: data; it must equal the `Name` of `ios/DeskCashDrawerModule.swift` and `android/.../DeskCashDrawerModule.kt`
 *           (a test reads both).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4; ADR 0052 (Stackra's `CASH_DRAWER_MODULE`, renamed, see NOTICE).
 */

/** The Expo module name. */
export const CASH_DRAWER_MODULE = "DeskCashDrawer";
