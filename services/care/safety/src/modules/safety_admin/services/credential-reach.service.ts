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
 * of `perms` on the academy's root (a branch or team reader). `credentialBoardLevel` builds the
 * board response's `scope` on it, so the console's line follows the server's answer and is never
 * guessed from a role or a grant on the client. Fails closed: with no root known, the board is
 * scoped (and `staffReachFrom` narrows it).
 */
export function credentialBoardScoped(
  holds: HoldsAt,
  root: string | null,
  perms: readonly AcademorixPermission[],
): boolean {
  return !(root && perms.some((p) => holds(p, root)));
}

/**
 * ACA-3192 wave f6 (CTO 3 Dec): the level a reader's board is narrowed at, for the console's line.
 * Written out (an Encore response type, never computed from a const array).
 *
 * - `academy`: a reader on the academy's root; every staff member comes back, no line.
 * - `node`: a reader granted above teams (a branch manager or front desk on a branch): "Showing
 *   staff of your {level} teams", the level named from `scopePath`'s node by the client.
 * - `team`: a reader granted on teams only (a head coach): "Showing staff of your teams".
 */
export type CredentialBoardScope = "academy" | "node" | "team";

/** The board's scope and, for `node`, the reader's grant node the console names the level of. */
export interface CredentialBoardLevel {
  scope: CredentialBoardScope;
  /** The shallowest node (above teams) the reader holds a reader permission on; null otherwise. */
  scopePath: string | null;
}

/** Whether `path` sits strictly under `node` (ltree, dot-separated). */
function strictlyUnder(path: string, node: string): boolean {
  return path.startsWith(`${node}.`);
}

/**
 * The reader's level, from the caller's own grants (`grantedPaths`, from the session) and the
 * academy's team nodes; never from client input. `academy` exactly when `credentialBoardScoped`
 * says the rows are not narrowed, so the line and the rows never disagree. Otherwise `node` when one
 * of `perms` is held on a granted node with a team node strictly under it, else `team` (a grant on
 * teams only; also the fail-closed answer with no root and no such node: the narrowest wording).
 */
export function credentialBoardLevel(
  holds: HoldsAt,
  root: string | null,
  perms: readonly AcademorixPermission[],
  grantedPaths: readonly string[],
  teamPaths: ReadonlyMap<string, string>,
): CredentialBoardLevel {
  if (!credentialBoardScoped(holds, root, perms)) return { scope: "academy", scopePath: null };
  const teams = [...teamPaths.values()];
  const above = [...new Set(grantedPaths)]
    .filter((g) => g !== root && perms.some((p) => holds(p, g)))
    .filter((g) => teams.some((t) => strictlyUnder(t, g)))
    .sort((x, y) => x.split(".").length - y.split(".").length || x.localeCompare(y));
  return above[0] ? { scope: "node", scopePath: above[0] } : { scope: "team", scopePath: null };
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
