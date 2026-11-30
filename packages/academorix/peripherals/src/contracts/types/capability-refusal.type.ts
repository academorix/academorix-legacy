/**
 * Purpose: `CapabilityRefusal`, the typed refusal a peripheral call resolves to instead of throwing: the device is not
 *          there, not answering or switched off (`unavailable`), or the system refused the permission
 *          (`permission_denied`).
 * Boundary: a type only; data, never an exception. The two codes are the whole set, so a caller can index a
 *           translation table by them. It never carries what was printed, scanned or paid.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `@stackra/platform` contracts, see NOTICE).
 */
import type { PeripheralCapability } from "../enums/peripheral-capability.enum";

/** Why a peripheral call did not happen. */
export interface CapabilityRefusal {
  /** `unavailable`: not here, not answering or switched off; `permission_denied`: the permission was refused. */
  readonly code: "unavailable" | "permission_denied";

  /** The capability that refused. */
  readonly capability: PeripheralCapability;
}
