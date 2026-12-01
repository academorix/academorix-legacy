/**
 * Purpose: `MemoryCashDrawerDriver`, the `CashDrawer` driver that opens nothing real: the driver of tests and of local
 *          development (`memory` platform only).
 * Boundary: no device is touched. `opened` counts the opens; a test sets `isPresent = false` to see the refusal a
 *           missing drawer gives (capability `print`, as through a printer).
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/drivers/memory-cash-drawer.driver.ts`, now
 *                     `implements CashDrawer`, see NOTICE).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { CashDrawer } from "../../contracts/ports/cash-drawer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import { refuse } from "../functions/refuse.function";

/**
 * A cash drawer in memory.
 *
 * @example
 * const drawer = new MemoryCashDrawerDriver();
 * await drawer.open();
 * drawer.opened; // 1
 */
export class MemoryCashDrawerDriver implements CashDrawer {
  /** Whether the drawer answers; false makes every call refuse with `unavailable`. */
  isPresent = true;

  /** How many times the drawer was opened. */
  opened = 0;

  /** Answers while present. */
  async probe(): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
    return { ok: true, data: undefined };
  }

  /** Counts the open. */
  async open(): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
    this.opened += 1;
    return { ok: true, data: undefined };
  }
}
