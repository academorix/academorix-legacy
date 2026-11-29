/**
 * Purpose: `OffCustomerDisplayDriver`, the `CustomerDisplay` of a desk whose display is switched off, not available on
 *          this platform, or has no driver here yet: every call refuses with `unavailable` (capability `window`).
 * Boundary: no window is touched and no view is kept.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { CustomerDisplay } from "../../contracts/ports/customer-display.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import { refuse } from "../functions/refuse.function";

/**
 * A customer display that is off.
 *
 * @example
 * await new OffCustomerDisplayDriver().clear(); // { ok: false, error: { code: "unavailable", capability: "window" } }
 */
export class OffCustomerDisplayDriver implements CustomerDisplay {
  /** Refuses. */
  async probe(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Window, "unavailable");
  }

  /** Refuses; the view is not kept. */
  async show(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Window, "unavailable");
  }

  /** Refuses. */
  async clear(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Window, "unavailable");
  }
}
