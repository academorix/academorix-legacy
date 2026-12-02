import { isWithin } from "../platform/tenancy";

/*
 * The front desk's two persona settings (spec 057 V.28), as pure rules shared by the service,
 * the console and the app:
 *   `frontDesk.defaultBranch`            the branch a member's desk opens on ("" = the first
 *                                        branch they are granted);
 *   `frontDesk.kiosk.autoSignOutMinutes` how long a shared desk / kiosk session may sit
 *                                        unused before it is signed out.
 */

/** The scope-type key of a branch node (the academy may rename the word, never the key). */
export const DESK_BRANCH_LEVEL = "branch";

export interface DeskBranch {
  id: string;
  name: string;
  path: string;
}

/**
 * The branches a member can run a desk at: the branch nodes inside their grants, by name.
 * `nodes` is the selectable part of the tree (already inside a grant).
 */
export function deskBranches(
  nodes: readonly { id: string; type: string; name: string; path: string; status?: string }[],
): DeskBranch[] {
  return nodes
    .filter((n) => n.type === DESK_BRANCH_LEVEL && n.status !== "archived")
    .map((n) => ({ id: n.id, name: n.name, path: n.path }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The branch the desk opens on. With fewer than two branches there is nothing to choose and
 * no filter (null: everything the member may see). Otherwise the saved branch when it is
 * still one of theirs, else the first: a stale or foreign id never selects anything.
 */
export function resolveDeskBranch<B extends { id: string }>(
  saved: unknown,
  branches: readonly B[],
): B | null {
  if (branches.length < 2) return null;
  return branches.find((b) => b.id === saved) ?? branches[0]!;
}

/** Whether a row carrying `scopePath` (a session's team, a gate) belongs to the desk's branch. */
export function inDeskBranch(scopePath: string, branchPath: string | null | undefined): boolean {
  return !branchPath || isWithin(scopePath, branchPath);
}

export const KIOSK_AUTO_SIGN_OUT_DEFAULT_MINUTES = 15;
export const KIOSK_AUTO_SIGN_OUT_MIN_MINUTES = 1;
export const KIOSK_AUTO_SIGN_OUT_MAX_MINUTES = 240;
/** How long before the sign-out the desk says so. */
export const KIOSK_SIGN_OUT_WARNING_MS = 60_000;

/** The setting's value as whole minutes inside its bounds; anything else is the default. */
export function kioskAutoSignOutMinutes(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= KIOSK_AUTO_SIGN_OUT_MIN_MINUTES &&
    value <= KIOSK_AUTO_SIGN_OUT_MAX_MINUTES
    ? value
    : KIOSK_AUTO_SIGN_OUT_DEFAULT_MINUTES;
}

export interface KioskIdleState {
  state: "active" | "warning" | "expired";
  remainingMs: number;
}

/**
 * Where an unused desk stands: `expired` once `minutes` passed since the last use, `warning`
 * in the last minute before that. A clock that went backwards counts as no time passed.
 */
export function kioskIdleState(
  lastActivityMs: number,
  nowMs: number,
  minutes: number,
): KioskIdleState {
  const idle = Math.max(0, nowMs - lastActivityMs);
  const remainingMs = minutes * 60_000 - idle;
  if (remainingMs <= 0) return { state: "expired", remainingMs: 0 };
  return { state: remainingMs <= KIOSK_SIGN_OUT_WARNING_MS ? "warning" : "active", remainingMs };
}
