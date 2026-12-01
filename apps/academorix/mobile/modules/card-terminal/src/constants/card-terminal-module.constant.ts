/**
 * Purpose: `CARD_TERMINAL_MODULE`, the name this folder's Expo module registers (`Name("DeskCardTerminal")` in the Swift
 *          and Kotlin, both the Stripe and the off halves), which the mobile desk hardware home looks up with
 *          `requireOptionalNativeModule`.
 * Boundary: data; it must equal the `Name` of every half (a test reads them) and is one of the desk module names the
 *           import check refuses outside a driver home (`native-lookup`).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5; ADR 0052 (Stackra's `StackraCardTerminal`, renamed, see NOTICE).
 */

/** The Expo module name. */
export const CARD_TERMINAL_MODULE = "DeskCardTerminal";
