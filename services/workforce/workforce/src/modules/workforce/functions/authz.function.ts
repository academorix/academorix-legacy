import { decodeCursor, encodeCursor, fromPublicId, pageLimit } from "@academorix/db";
import type { IdKind } from "@academorix/domain";
import { config, iam } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, ownNodeOf, requireOnNode, tenantCaller } from "#lib/authz";
import { coded } from "#lib/errors";
import { makeModuleGate } from "#lib/module-gate";
import {
  computeVenueReach,
  inReach,
  type ReachVenue,
  type VenueReach,
} from "./rules-reach.function";
import { workforceSettings, type WorkforceSettings } from "../listeners/settings-read.listener";
import { readAcademy } from "./venues.function";

/*
 * workforce's shared endpoint helpers. Every `api-*.ts` file uses these and nothing else for
 * authorisation, the module gate and paging, so the rules stay in one place. Tenant and caller
 * come from AuthData only; a staff member is never taken from a request on a self endpoint.
 *
 * Exported signatures (keep this block current):
 *
 *   type Caller = AuthData & { tenantID: string }
 *
 *   selfCaller(): { a: Caller; staffId: string }
 *       tenantCaller + `workforce.self`. `staffId` is `a.userID`: the signed-in staff member.
 *   viewerCaller(): Caller
 *       tenantCaller + `workforce.view` (the whole academy's rota, swaps, leave, clock events).
 *   managerCaller(write = true): Caller
 *       tenantCaller + `workforce.manage`. With `write = false` a holder of `workforce.view`
 *       passes too (a read that managers and viewers share).
 *   readerCaller(): { a: Caller; staffId: string; all: boolean }
 *       Self-or-all reads: passes with `workforce.view`, `workforce.manage` or `workforce.self`;
 *       `all` is true for the first two (see everyone), false for self only (own rows).
 *   assertModuleOn(a: Caller): Promise<void>
 *       Refuses with failed_precondition `workforce_module_off` while the `workforce` module is
 *       off for the caller's academy. The answer is the shared gate's (makeModuleGate,
 *       ../../lib/module-gate.ts; ACA-2890): a stored OFF refuses, a global kill switch refuses
 *       over an academy's ON, and while config can't be read the shared rules decide (kill switch
 *       last known engaged or not known: refused; else the academy's last-known answer; else the
 *       catalogue default).
 *   moduleOn(a: Caller): Promise<boolean>
 *       The same answer as a boolean, for the internal contract calls that reply `moduleOn: false`.
 *   assertHandoverOn(a: Caller): Promise<void>
 *       Refuses with failed_precondition `workforce_handover_off` while the capability flag
 *       `workforce.handover` is off for the caller's academy (also when it can't be read). Called
 *       after `assertModuleOn`, so the module's own refusal comes first.
 *   assertStatusOn(a: Caller): Promise<void>
 *       Refuses with failed_precondition `workforce_status_off` while the `workforce.staffStatus`
 *       capability is off for the caller (also when it can't be read). Call it after `assertModuleOn`.
 *   statusViewerCaller(): Caller
 *       tenantCaller + `workforce.status.view` (who is reachable: the status word only).
 *   readsAsStaff(a: Caller): boolean
 *       Whether the caller reads staff statuses as staff (`workforce.self`, `workforce.view` or
 *       `workforce.manage`) rather than as a family member.
 *   auditScopePath(a: AuthData): string
 *       The `scopePath` of an audit input: the caller's academy root, or "" without one.
 *   checkId(kind: IdKind, id: string): string
 *       The id itself when it is a public id of `kind`, else invalid_argument `workforce_invalid_id`.
 *
 * Venue reach (setting `workforce.rota.branchManagersSeeAll`; the pure part is `rules-reach.ts`):
 * the `*Caller` guards above ask "held anywhere in the academy" (`can(a, key, null)`). With the
 * setting on (default) that is the whole answer. With it off, the rota endpoints narrow a
 * manager's / viewer's reach to the venues whose scheduling scope path lies inside a scope where
 * they hold the permission; a caller with an academy-wide grant (owner, admin) still reaches
 * everything. Leave, availability and balances are staff-level and never go through this.
 *
 *   type VenueReach = ReadonlySet<string> | null     null = every venue (and events with no shift)
 *   type ReachKey = "workforce.view" | "workforce.manage"
 *   venueReach(a, keys, settings, venues): VenueReach
 *       Sync: the venue ids the caller reaches with ANY of `keys`; null for all.
 *   loadVenueReach(a, keys): Promise<VenueReach>
 *       Reads the setting and (only when it is off) the academy's venues, then `venueReach`.
 *   inReach(reach, venueId | null): boolean          (re-exported from rules-reach.ts)
 *   assertVenueReach(reach, venueId, notFound): void
 *       Throws `notFound()` when the venue is outside the reach: a record of a venue the caller
 *       can't reach is `not_found` (workforce_shift_not_found ...), never permission_denied, so
 *       nothing leaks about whether it exists.
 *
 * Writes check the record's own node (ACA-2649, CTO 28 Nov), never "held anywhere":
 *
 *   assertVenueWrite(a, key, venues, venueId, notFound): void
 *       A rota write about a venue (create / assign / cancel a shift, approve / reject a swap, a
 *       manual clock entry on a shift, taking a shift): `key` on the venue's own node (an empty
 *       scope path is the academy root), whatever `branchManagersSeeAll` says (it widens what a
 *       branch manager SEES, never what they change); outside it, `notFound()`.
 *   assertStaffWrite(a, key, staffId, notFound): Promise<void>
 *       A staff-level write about another staff member (leave decisions, balances, a manual clock
 *       entry with no shift): `key` on the academy root, or on a node where the staff member holds
 *       a grant at or under it (iam `pathHolders`: their branch); anyone else is `notFound()`.
 *   staffWriteAllowed(a, key, staffId): Promise<boolean>     the same answer as a boolean
 *   assertTaskWrite(a, key, venues, { shiftVenueId, staffId }, notFound): Promise<void>
 *       A duty task: on its shift's venue node, or (no shift) on its staff member's branch.
 *   taskWriteAllowed(a, key, venues, { shiftVenueId, staffId }): Promise<boolean>   as a boolean
 *   venueWriteReach(a, key, venues): VenueReach
 *       A batch write (publish): the venues whose own node carries `key`; null on the root.
 *   selfCaller()
 *       A staff member's own records (leave, availability, their assignments and requests) sit on
 *       their own node: `workforce.self` is checked on their own grant's node.
 *
 * Paging (`@academorix/db` cursors; rows are read newest-first or oldest-first by one instant,
 * the public id breaks ties, `limit + 1` rows are read):
 *
 *   interface Page<T> { items: T[]; nextCursor: string | null }
 *   readCursor(cursor: string | null | undefined, idKind: IdKind): { at: Date; id: string } | null
 *   limitOf(limit: number | null | undefined): number          1..100, default 50
 *   pageOf<T>(rows: readonly T[], limit: number,
 *             key: (row: T) => { at: Date; id: string }): { rows: T[]; nextCursor: string | null }
 */

export type Caller = AuthData & { tenantID: string };

const denied = (permission: string) =>
  coded.permissionDenied("workforce_missing_permission", `missing permission ${permission}`);

/** The signed-in staff member: `workforce.self`; `staffId` is the caller's own user id. */
export function selfCaller(): { a: Caller; staffId: string } {
  const a = tenantCaller();
  if (!can(a, "workforce.self", ownNodeOf(a, "workforce.self"))) throw denied("workforce.self");
  return { a, staffId: a.userID };
}

/** `workforce.view`: the whole academy's rota, swaps, leave and clock events. */
export function viewerCaller(): Caller {
  const a = tenantCaller();
  if (!can(a, "workforce.view", null)) throw denied("workforce.view");
  return a;
}

/**
 * `workforce.manage` (the rota, approvals, balances, manual clock entries). With `write = false`
 * a holder of `workforce.view` is accepted too, for a read managers and viewers share.
 */
export function managerCaller(write = true): Caller {
  const a = tenantCaller();
  if (can(a, "workforce.manage", null)) return a;
  if (!write && can(a, "workforce.view", null)) return a;
  throw denied("workforce.manage");
}

/** Self-or-all reads: `all` is true for `workforce.view` / `workforce.manage` holders. */
export function readerCaller(): { a: Caller; staffId: string; all: boolean } {
  const a = tenantCaller();
  const all = can(a, "workforce.view", null) || can(a, "workforce.manage", null);
  if (!all && !can(a, "workforce.self", null)) throw denied("workforce.self");
  return { a, staffId: a.userID, all };
}

// --- venue reach -----------------------------------------------------------------------------------

export type { VenueReach };
export { inReach };

export type ReachKey = "workforce.view" | "workforce.manage";

/** The venue ids the caller reaches with any of `keys`; null = all (see the header comment). */
export function venueReach(
  a: Caller,
  keys: readonly ReachKey[],
  settings: Pick<WorkforceSettings, "branchManagersSeeAll">,
  venues: Iterable<ReachVenue>,
): VenueReach {
  return computeVenueReach({
    branchManagersSeeAll: settings.branchManagersSeeAll,
    rootPath: auditScopePath(a),
    venues,
    canAt: (path) => keys.some((k) => can(a, k, path)),
  });
}

/** `venueReach` with the academy's setting and venues read for the caller (venues only when needed). */
export async function loadVenueReach(a: Caller, keys: readonly ReachKey[]): Promise<VenueReach> {
  const settings = await workforceSettings(a.tenantID);
  if (settings.branchManagersSeeAll) return null;
  return venueReach(a, keys, settings, (await readAcademy()).venues.values());
}

/** `not_found` (the caller's own error) when `venueId` is outside the reach. */
export function assertVenueReach(
  reach: VenueReach,
  venueId: string | null,
  notFound: () => Error,
): void {
  if (!inReach(reach, venueId)) throw notFound();
}

// --- writes: the record's own node (ACA-2649) --------------------------------------------------------

export type WorkforceKey = "workforce.self" | "workforce.view" | "workforce.manage";

/** A rota write about a venue: `key` on the venue's own node, else `notFound()` (header comment). */
export function assertVenueWrite(
  a: Caller,
  key: WorkforceKey,
  venues: ReadonlyMap<string, { scopePath: string }>,
  venueId: string | null,
  notFound: () => Error,
): void {
  const venue = venueId === null ? undefined : venues.get(venueId);
  if (venueId !== null && !venue) throw notFound();
  requireOnNode(a, key, venue?.scopePath || auditScopePath(a), notFound);
}

/**
 * A staff-level write about `staffId`: `key` on the academy root, or on a node of the caller's
 * where the staff member holds a grant at or under it; else `notFound()` (header comment).
 */
export async function assertStaffWrite(
  a: Caller,
  key: WorkforceKey,
  staffId: string,
  notFound: () => Error,
): Promise<void> {
  if (await staffWriteAllowed(a, key, staffId)) return;
  throw notFound();
}

/** Whether `assertStaffWrite` passes: `key` on the root, or on a node of the staff member's branch. */
export async function staffWriteAllowed(
  a: Caller,
  key: WorkforceKey,
  staffId: string,
): Promise<boolean> {
  const root = auditScopePath(a);
  if (root && can(a, key, root)) return true;
  for (const node of new Set(a.grantedPaths)) {
    if (!can(a, key, node)) continue;
    const { holders } = await iam.pathHolders({ scopePath: node });
    if (holders.some((h) => h.userId === staffId)) return true;
  }
  return false;
}

/**
 * A manager's write about a duty task: a task on a shift is the shift venue's
 * (`assertVenueWrite`), a task with no shift is its staff member's (`assertStaffWrite`); else
 * `notFound()`. `shiftVenueId` is the venue of the task's shift, or null for a task with no shift.
 */
export async function assertTaskWrite(
  a: Caller,
  key: WorkforceKey,
  venues: ReadonlyMap<string, { scopePath: string }>,
  task: { shiftVenueId: string | null; staffId: string | null },
  notFound: () => Error,
): Promise<void> {
  if (!(await taskWriteAllowed(a, key, venues, task))) throw notFound();
}

/** Whether `assertTaskWrite` passes (see there). */
export async function taskWriteAllowed(
  a: Caller,
  key: WorkforceKey,
  venues: ReadonlyMap<string, { scopePath: string }>,
  task: { shiftVenueId: string | null; staffId: string | null },
): Promise<boolean> {
  if (task.shiftVenueId !== null) {
    const venue = venues.get(task.shiftVenueId);
    return venue !== undefined && can(a, key, venue.scopePath || auditScopePath(a));
  }
  return task.staffId !== null && (await staffWriteAllowed(a, key, task.staffId));
}

/**
 * The venues a batch write (publishing a period's rota) may change: those where the caller holds
 * `key` on the venue's own node (an empty scope path is the academy root); null = every venue,
 * for a caller holding it on the academy root. Never widened by `branchManagersSeeAll`.
 */
export function venueWriteReach(
  a: Caller,
  key: WorkforceKey,
  venues: ReadonlyMap<string, { scopePath: string }>,
): VenueReach {
  const root = auditScopePath(a);
  if (root && can(a, key, root)) return null;
  const out = new Set<string>();
  for (const [id, v] of venues) if (can(a, key, v.scopePath || root)) out.add(id);
  return out;
}

// --- the module gate ----------------------------------------------------------------------------

/**
 * The shared gate (ACA-2890), never a copy of it: it keeps the 30-second answers per academy,
 * member and key, the per-academy last-known answers and the kill switch's last state, and decides
 * through moduleVerdict (../../lib/flag-answer.ts). It reads `workforce` only.
 */
const gate = makeModuleGate((_kind, _key, authData) =>
  config.moduleFlag({ key: "workforce" }, authData ? { authData } : undefined),
);

/** Clears the gate's cached and last-known answers (tests). */
export function _resetModuleCache(): void {
  gate.reset();
  statusFlagCache.clear();
}

/**
 * The `workforce` module for the caller's own academy and user. Config is asked with the
 * request's AuthData through the shared gate, which answers the kill switch, the stored state and
 * the fallback rules.
 */
export async function moduleOn(a: Caller): Promise<boolean> {
  return gate.moduleOn("workforce", a.tenantID);
}

/** `moduleOn`, refusing with failed_precondition `workforce_module_off` when it is off. */
export async function assertModuleOn(a: Caller): Promise<void> {
  if (!(await moduleOn(a)))
    throw coded.failedPrecondition(
      "workforce_module_off",
      "Workforce isn't switched on for this academy",
    );
}

/** The shift handover's flag (ACA-1507). */
export const HANDOVER_FLAG = "workforce.handover";

/** `workforce_handover_off` while `workforce.handover` is off for the caller (fails closed). */
export async function assertHandoverOn(a: Caller): Promise<void> {
  const on = await config.capabilityFlag({ key: HANDOVER_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on)
    throw coded.failedPrecondition(
      "workforce_handover_off",
      "Shift handovers aren't switched on for this academy",
    );
}

// --- staff status (ACA-1837) --------------------------------------------------------------------

const STATUS_FLAG = "workforce.staffStatus";
/** How long a staff status flag answer is kept (the module gate keeps its own 30 seconds). */
const STATUS_TTL_MS = 30_000;
const statusFlagCache = new Map<string, { on: boolean; at: number }>();

/**
 * The `workforce.staffStatus` capability for the caller's own academy and user: off everywhere
 * until an operator turns it on for an academy, so every staff status endpoint refuses with `workforce_status_off`
 * (failed_precondition) while it is off. Read with the request's AuthData, kept 30 seconds; a
 * failed read is "off" (fails closed). Call it right after `assertModuleOn`: both must be on.
 */
export async function assertStatusOn(a: Caller): Promise<void> {
  const key = `${a.tenantID}\u0000${a.userID}`;
  const hit = statusFlagCache.get(key);
  let on: boolean;
  if (hit && Date.now() - hit.at < STATUS_TTL_MS) on = hit.on;
  else {
    try {
      on = (await config.capabilityFlag({ key: STATUS_FLAG }, { authData: a })).on;
    } catch {
      on = false;
    }
    statusFlagCache.set(key, { on, at: Date.now() });
    if (statusFlagCache.size > 5000) {
      const oldest = statusFlagCache.keys().next();
      if (!oldest.done) statusFlagCache.delete(oldest.value);
    }
  }
  if (!on)
    throw coded.failedPrecondition(
      "workforce_status_off",
      "Staff status isn't switched on for this academy",
    );
}

/** `workforce.status.view`: who is reachable (the status word only). */
export function statusViewerCaller(): Caller {
  const a = tenantCaller();
  if (!can(a, "workforce.status.view", null)) throw denied("workforce.status.view");
  return a;
}

/**
 * Whether the caller reads staff statuses as staff (every staff member's word: staff, the front
 * desk, managers) or as a family member (only the coaches of their own children's teams). The
 * server decides it from the caller's grants, never from the request.
 */
export const readsAsStaff = (a: Caller): boolean =>
  can(a, "workforce.self", null) ||
  can(a, "workforce.view", null) ||
  can(a, "workforce.manage", null);

// --- audit + ids --------------------------------------------------------------------------------

/** The academy root among the caller's granted paths (first segment, sorted), or "". */
export function auditScopePath(a: Pick<AuthData, "grantedPaths">): string {
  return [...new Set(a.grantedPaths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? "";
}

/** The id when it is a public id of `kind`; anything else is `invalid_argument`. */
export function checkId(kind: IdKind, id: string): string {
  try {
    fromPublicId(kind, id);
  } catch {
    throw coded.invalidArgument("workforce_invalid_id", `not a valid ${kind} id`);
  }
  return id;
}

// --- paging -------------------------------------------------------------------------------------

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** The page size asked for, 1..100 (default 50). */
export const limitOf = (limit: number | null | undefined): number => pageLimit(limit);

/** A cursor of one instant and the row's public id; null when absent, `invalid_cursor` when bad. */
export function readCursor(
  cursor: string | null | undefined,
  idKind: IdKind,
): { at: Date; id: string } | null {
  try {
    const c = decodeCursor(cursor);
    if (!c) return null;
    if (Number.isNaN(Date.parse(String(c.k)))) throw new Error("bad k");
    fromPublicId(idKind, c.id);
    return { at: new Date(String(c.k)), id: c.id };
  } catch {
    throw coded.invalidArgument("workforce_invalid_cursor", "invalid cursor");
  }
}

/**
 * Trims `limit + 1` rows read to a page and builds the next cursor from the last kept row
 * (`nextCursor` is null on the last page).
 */
export function pageOf<T>(
  rows: readonly T[],
  limit: number,
  key: (row: T) => { at: Date; id: string },
): { rows: T[]; nextCursor: string | null } {
  const kept = rows.slice(0, limit);
  const last = kept[kept.length - 1];
  if (rows.length <= limit || !last) return { rows: kept, nextCursor: null };
  const k = key(last);
  return { rows: kept, nextCursor: encodeCursor({ k: k.at.toISOString(), id: k.id }) };
}
