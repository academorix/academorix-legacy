/**
 * Purpose: `DrawerPin`, the pin of the receipt printer's drawer connector the cash drawer is wired to: 2 on most
 *          drawers, 5 on the rest.
 * Boundary: a type only; the two pins an ESC/POS drawer kick can pulse.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/types/drawer-pin.type.ts`, see NOTICE).
 */

/** The drawer connector pin. */
export type DrawerPin = 2 | 5;
