/*
 * Stores that hold an idempotency key between screens (a check-out attempt, an expense claim attempt)
 * register their reset here, and the per-user reset (`session-reset.ts`) calls them all on sign-out,
 * sign-in and an academy switch, so the next person on a shared phone never inherits a key or a body.
 * Pure (no React Native imports): tested in node.
 */
const resets = new Set<() => void>();

/** Registers a store's reset; returns the function that unregisters it. */
export function registerRequestKeyReset(reset: () => void): () => void {
  resets.add(reset);
  return () => {
    resets.delete(reset);
  };
}

/** Runs every registered reset. A failing one never stops the others. */
export function forgetRequestKeys(): void {
  for (const reset of resets) {
    try {
      reset();
    } catch {
      // keep going
    }
  }
}
