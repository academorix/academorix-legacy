/**
 * Purpose: `OffCashDrawerDriver`, the `CashDrawer` of a desk whose drawer is switched off, not available on this
 *          platform, or has no driver here yet: every call refuses with `unavailable` (capability `print`).
 * Boundary: no device is touched. Opening a drawer is cash access, so this is the drawer every desk gets until the
 *           academy's Ops switch and the desk's own switch are both on.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { CashDrawer } from "../../contracts/ports/cash-drawer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import { refuse } from "../functions/refuse.function";

/**
 * A cash drawer that is off.
 *
 * @example
 * await new OffCashDrawerDriver().open(); // { ok: false, error: { code: "unavailable", capability: "print" } }
 */
export class OffCashDrawerDriver implements CashDrawer {
  /** Refuses. */
  async probe(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }

  /** Refuses; the drawer stays shut. */
  async open(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }
}
