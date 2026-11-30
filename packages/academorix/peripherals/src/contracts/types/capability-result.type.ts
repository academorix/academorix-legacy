/**
 * Purpose: `CapabilityResult<T>`, what a peripheral call that may be refused resolves to: `{ ok: true, data }` or
 *          `{ ok: false, error }` with a `CapabilityRefusal`.
 * Boundary: a type only. A refusal is a value the caller branches on (`if (!result.ok) toast(...)`), never a thrown
 *           error; a programming error (a malformed raster) still throws. Plain data, so it crosses the desktop
 *           bridge and a native module boundary unchanged.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `@stackra/platform` contracts, see NOTICE).
 */
import type { CapabilityRefusal } from "./capability-refusal.type";

/**
 * The outcome of a peripheral call.
 *
 * @example
 * const printed = await printer.print(receipt);
 * if (!printed.ok) toast.warning(t(`peripherals.refusal.${printed.error.code}`));
 */
export type CapabilityResult<T = undefined> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: CapabilityRefusal };
