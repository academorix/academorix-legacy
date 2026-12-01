/**
 * Purpose: `withTabLock(name, task, options)`, the lock half of the coordinator: runs `task` while this tab leads the
 *          named election, so only one tab of the browser runs it at a time, and resigns when it settles.
 * Boundary: a lock is an election held for one task, so a lock and an election of the same name exclude each other.
 *           It waits as long as another tab holds the name; with the BroadcastChannel fallback, even a free lock is
 *           taken only after three heartbeats. Browser tabs only, never a server lock.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3; ADR 0052 (copied from Stackra `@stackra/coordinator`
 *                     `core/functions/with-tab-lock.function.ts`, see NOTICE).
 */
import type { ElectLeaderOptions } from "./coordinator.types";
import { electLeader } from "./elect-leader.function";

/**
 * Runs `task` once this tab holds the named lock, then releases it, whether the task resolves or throws.
 *
 * @throws whatever `task` throws, after the lock is released.
 * @example
 * const saved = await withTabLock("peripherals.settings", () => saveDeskSettings(next));
 */
export async function withTabLock<T>(
  name: string,
  task: () => T | Promise<T>,
  options?: ElectLeaderOptions,
): Promise<T> {
  const election = electLeader(name, options);
  try {
    await election.whenLeader();
    return await task();
  } finally {
    election.resign();
  }
}
