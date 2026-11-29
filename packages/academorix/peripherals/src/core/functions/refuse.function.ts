/**
 * Purpose: `refuse`, which builds the typed refusal a peripheral call resolves to when no device answers, the device
 *          is switched off, or its permission is refused.
 * Boundary: data only: it throws nothing. Exported from the driver toolkit (`@academorix/peripherals/drivers`) for
 *           the desktop and native drivers, so every driver spells a refusal the same way.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/functions/refuse.function.ts`, see NOTICE).
 */
import type { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { CapabilityRefusal } from "../../contracts/types/capability-refusal.type";

/**
 * The failed result of a call to `capability`.
 *
 * @example
 * if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
 */
export function refuse(
  capability: PeripheralCapability,
  code: CapabilityRefusal["code"],
): { readonly ok: false; readonly error: CapabilityRefusal } {
  return { ok: false, error: { code, capability } };
}
