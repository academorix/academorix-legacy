/**
 * Purpose: the `CustomerDisplay` port: the desk's customer-facing display (Shop). It shows a view (basket, total,
 *          message) and clears it, each as a `CapabilityResult` that refuses with capability `window` when no display
 *          is there.
 * Boundary: an interface. The display itself is a second window (Electron) or a device; the driver only delivers
 *           views to it. Money arrives in minor units and is formatted on the display.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/ports/customer-display.port.ts`, see NOTICE).
 */
import type { CapabilityResult } from "../types/capability-result.type";
import type { CustomerDisplayView } from "../types/customer-display-view.type";

/**
 * The customer-facing display.
 *
 * @example
 * await peripherals.customerDisplay.show({ lines: [{ label, amount }], total, message: null });
 */
export interface CustomerDisplay {
  /** Whether views can be delivered now. */
  probe(): Promise<CapabilityResult>;

  /** Shows `view`, replacing the one before. */
  show(view: CustomerDisplayView): Promise<CapabilityResult>;

  /** Clears the display (the idle screen). */
  clear(): Promise<CapabilityResult>;
}
