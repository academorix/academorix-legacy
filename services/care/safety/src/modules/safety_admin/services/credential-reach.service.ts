import type { AcademorixPermission } from "@academorix/iam";

/*
 * ACA-3192: who reads the Staff credentials board (`GET /safety/credentials`) and whose rows they
 * get, decided on the server from the caller's grants and never by the client. Pure: the action
 * passes `holds` (the caller's `can`) and the academy's team nodes, so the rule is unit-tested
 * without a database (credential-reach.test.ts) and by the Encore suite end to end
 * (credential-board-access.test.ts).
 *
 * The reader permissions are written out here, never read from the console area table: the
 * console's "credentials" area (`/health/credentials`) only decides what the nav and route gate
 * show. A parity test keeps that area's `anyOf` inside CREDENTIAL_READERS, so widening the page in
 * the UI alone fails a test instead of quietly widening this read.
 */

/**
 * The permissions the credential board is read under: `safety.manage` (owner, admin, a branch
 * manager) or `reception.checkin` (the front desk; a head coach, whose grant sits on their team's
 * node, so their reach is their own teams).
 */
export const CREDENTIAL_READERS = [
  "safety.manage",
  "reception.checkin",
] as const satisfies readonly AcademorixPermission[];

/** Whether the caller holds `permission` unconditionally at `scopePath` (null = anywhere). */
export type HoldsAt = (permission: AcademorixPermission, scopePath: string | null) => boolean;

/** The part of a staff row the reach reads: the teams they work on. */
export interface StaffTeams {
  teamIds: readonly string[];
}

/**
 * Whether the caller may read the board at all: a console member holding one of
 * CREDENTIAL_READERS on some node. Which rows come back is `staffReachFrom`'s answer.
 */
export function mayReadCredentialBoard(holds: HoldsAt): boolean {
  return holds("console.access", null) && CREDENTIAL_READERS.some((p) => holds(p, null));
}

/**
 * ACA-3192 wave f5 (CTO 3 Dec): whether the caller's board is narrowed, that is, they hold none
 * of `perms` on the academy's root (a branch or team reader). The board response carries it as
 * `scoped`, so the console's "Showing staff of your branch's teams" line follows the server's
 * answer and is never guessed from a role or a grant on the client. Fails closed: with no root
 * known, the board is scoped (and `staffReachFrom` narrows it).
 */
export function credentialBoardScoped(
  holds: HoldsAt,
  root: string | null,
  perms: readonly AcademorixPermission[],
): boolean {
  return !(root && perms.some((p) => holds(p, root)));
}

/**
 * Whose credentials the caller may see, by node. One of `perms` held on the academy's root
 * (owner, admin, the academy's front desk): every staff member. Otherwise (a head coach on their
 * team's node; a front desk or branch manager granted on a branch; any role granted on a team)
 * only staff on a team whose node such a grant covers. Staff with no team, or whose teams have no
 * node in `teamPaths`, are the academy's: root holders only (fail closed).
 */
export function staffReachFrom(
  holds: HoldsAt,
  root: string | null,
  perms: readonly AcademorixPermission[],
  teamPaths: ReadonlyMap<string, string>,
): (staff: StaffTeams) => boolean {
  if (!credentialBoardScoped(holds, root, perms)) return () => true;
  return (s) =>
    s.teamIds.some((t) => {
      const path = teamPaths.get(t);
      return !!path && perms.some((p) => holds(p, path));
    });
}
