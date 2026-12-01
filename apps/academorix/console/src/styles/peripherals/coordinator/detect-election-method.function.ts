/**
 * Purpose: `detectElectionMethod(realm)`, the best method a realm supports: Web Locks, else a BroadcastChannel, else
 *          memory. `electLeader` calls it with `globalThis` when no `method` option is given.
 * Boundary: feature detection only; it opens nothing. Web Locks are missing outside a secure context and on older
 *           engines.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3 (Web Locks with a BroadcastChannel fallback); ADR 0052 (copied from Stackra
 *                     `@stackra/coordinator` `core/functions/detect-election-method.function.ts`; the realm is a
 *                     parameter instead of a cast of `globalThis`, see NOTICE).
 */
import { ElectionMethod } from "./election-method.constant";

/** What detection reads of a realm. */
export interface ElectionRealm {
  readonly navigator?: { readonly locks?: { readonly request?: unknown } };
  readonly BroadcastChannel?: unknown;
}

/**
 * The first available of Web Locks, BroadcastChannel and memory.
 *
 * @example
 * detectElectionMethod(globalThis); // "web_locks" in a current browser
 */
export function detectElectionMethod(realm: ElectionRealm): ElectionMethod {
  if (typeof realm.navigator?.locks?.request === "function") return ElectionMethod.WebLocks;
  if (typeof realm.BroadcastChannel === "function") return ElectionMethod.BroadcastChannel;
  return ElectionMethod.Memory;
}
