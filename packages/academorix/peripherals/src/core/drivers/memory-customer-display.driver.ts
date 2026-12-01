/**
 * Purpose: `MemoryCustomerDisplayDriver`, the `CustomerDisplay` driver that shows into memory: the driver of tests and
 *          of local development (`memory` platform only).
 * Boundary: no window is touched. `current` is what the display shows now (`null` when cleared) and `shown` every view
 *           in order; a test sets `isPresent = false` to see the refusal.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/drivers/memory-customer-display.driver.ts`, now
 *                     `implements CustomerDisplay`, see NOTICE).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { CustomerDisplay } from "../../contracts/ports/customer-display.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { CustomerDisplayView } from "../../contracts/types/customer-display-view.type";
import { refuse } from "../functions/refuse.function";

/**
 * A customer display in memory.
 *
 * @example
 * const display = new MemoryCustomerDisplayDriver();
 * await display.show({ lines: [], total: { amountMinor: 0, currency: "AED" }, message: "Welcome" });
 * display.current?.message; // "Welcome"
 */
export class MemoryCustomerDisplayDriver implements CustomerDisplay {
  /** Every view shown, in order. */
  readonly shown: CustomerDisplayView[] = [];

  /** Whether a display is there; false makes every call refuse with `unavailable`. */
  isPresent = true;

  /** What the display shows now; null when cleared. */
  current: CustomerDisplayView | null = null;

  /** Answers while present. */
  async probe(): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Window, "unavailable");
    return { ok: true, data: undefined };
  }

  /** Shows `view` and records it. */
  async show(view: CustomerDisplayView): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Window, "unavailable");
    this.current = view;
    this.shown.push(view);
    return { ok: true, data: undefined };
  }

  /** Clears the display. */
  async clear(): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Window, "unavailable");
    this.current = null;
    return { ok: true, data: undefined };
  }
}
