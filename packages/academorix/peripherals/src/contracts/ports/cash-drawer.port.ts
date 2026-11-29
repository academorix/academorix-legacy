/**
 * Purpose: the `CashDrawer` port: the desk's cash drawer. It opens the drawer and answers a probe, each as a
 *          `CapabilityResult` that refuses with capability `print` when the drawer cannot be reached, because a drawer
 *          opens through the receipt printer it is wired to (or a till's built-in drawer).
 * Boundary: an interface. A drawer reports no open or closed state: an ESC/POS drawer kick is one-way. Opening the
 *           drawer is cash access, so the factory hands out a refusing drawer unless the academy's Ops switch and the
 *           device's own switch are both on.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/ports/cash-drawer.port.ts`, see NOTICE).
 */
import type { CapabilityResult } from "../types/capability-result.type";

/**
 * The cash drawer.
 *
 * @example
 * const opened = await peripherals.cashDrawer.open();
 * if (!opened.ok) toast.warning(t(`peripherals.refusal.${opened.error.code}`));
 */
export interface CashDrawer {
  /** Whether the drawer can be reached now. */
  probe(): Promise<CapabilityResult>;

  /** Opens the drawer. */
  open(): Promise<CapabilityResult>;
}
