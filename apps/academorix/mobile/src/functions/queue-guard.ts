/*
 * The warning shown before sign-out or an academy switch while the offline queue still holds
 * entries (spec 054 requirement 11.6): "Send now" or "Discard and continue". Pure — the alert,
 * the queue and the strings are injected — so it is unit-tested in node (`queue-guard.test.ts`).
 */

export type GuardChoice = "cancel" | "send" | "discard";

export interface QueueGuardDeps {
  /** Unsent entries of the current scope (pending + conflict). */
  unsent: readonly { key: string }[];
  /** Shows the three-way alert and resolves with the person's choice. */
  ask: (count: number) => Promise<GuardChoice>;
  flush: () => Promise<{ remaining: number; conflicts: number }>;
  discard: (key: string) => Promise<void>;
  /** Told when "Send now" could not empty the queue (offline, or the server refused some). */
  onStillUnsent?: (count: number) => void;
}

/** Resolves `true` when the caller may go on with the sign-out / switch. */
export async function confirmLeaveWithQueue(deps: QueueGuardDeps): Promise<boolean> {
  if (deps.unsent.length === 0) return true;
  const choice = await deps.ask(deps.unsent.length);
  if (choice === "cancel") return false;
  if (choice === "discard") {
    for (const e of deps.unsent) await deps.discard(e.key);
    return true;
  }
  const result = await deps.flush().catch(() => null);
  const left = result ? result.remaining + result.conflicts : deps.unsent.length;
  if (left === 0) return true;
  deps.onStillUnsent?.(left);
  return false;
}
