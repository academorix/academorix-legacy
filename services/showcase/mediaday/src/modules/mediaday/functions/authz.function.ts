import { decodeCursor, encodeCursor, fromPublicId, pageLimit } from "@academorix/db";
import type { IdKind } from "@academorix/domain";
import { config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { coded } from "#lib/errors";
import { makeModuleGate } from "../../../../../../platform/service-kit/module-gate";

/*
 * mediaday's shared endpoint helpers. Every endpoint uses these for authorisation, the module
 * gate and paging. Tenant and caller come from AuthData only; no athlete or tenant is taken from
 * a request except the athlete a staff member names in the path / body (checked to exist).
 *
 *   type Caller = AuthData & { tenantID: string }
 *   managerCaller(): Caller        tenantCaller + `mediaday.manage` (staff; guardian flows are MD-5)
 *   moduleIsOn(a): Promise<boolean>   the same gate's answer, without throwing (the overview)
 *   assertModuleOn(a): Promise<void>
 *       failed_precondition `mediaday_module_off` while the `mediaday` module is off for the
 *       caller's academy. The answer is the shared gate's (makeModuleGate, ../../lib/module-gate.ts;
 *       ACA-2890): a stored OFF refuses, a global kill switch refuses over an academy's ON, and
 *       while config can't be read the shared rules decide (kill switch last known engaged or not
 *       known: refused; else the academy's last-known answer; else the catalogue default).
 *   auditScopePath(a): string      the caller's academy root, or ""
 *   checkId(kind, id): string      the id when it is a public id of `kind`, else `mediaday_invalid_id`
 *   limitOf / readCursor / pageOf  newest-first paging by one instant, the public id breaks ties
 */

export type Caller = AuthData & { tenantID: string };

/** `mediaday.manage`: request, list and cancel portraits. */
export function managerCaller(): Caller {
  const a = tenantCaller();
  if (!can(a, "mediaday.manage", null))
    throw coded.permissionDenied(
      "mediaday_missing_permission",
      "missing permission mediaday.manage",
    );
  return a;
}

// --- the module gate ----------------------------------------------------------------------------

/**
 * The shared gate (ACA-2890), never a copy of it: it keeps the 30-second answers per academy,
 * member and key, the per-academy last-known answers and the kill switch's last state, and decides
 * through moduleVerdict (../../lib/flag-answer.ts). It reads `mediaday` only.
 */
const gate = makeModuleGate((_kind, _key, authData) =>
  config.moduleFlag({ key: "mediaday" }, authData ? { authData } : undefined),
);

/** Clears the gate's cached and last-known answers (tests). */
export function _resetModuleCache(): void {
  gate.reset();
}

/**
 * The `mediaday` module for the caller's own academy and user, refused with
 * `mediaday_module_off` while it is off. Config is asked with the request's AuthData through the
 * shared gate, which answers the kill switch, the stored state and the fallback rules.
 */
export async function assertModuleOn(a: Caller): Promise<void> {
  if (!(await gate.moduleOn("mediaday", a.tenantID)))
    throw coded.failedPrecondition(
      "mediaday_module_off",
      "Media day isn't switched on for this academy",
    );
}

/**
 * The same answer without throwing: the overview says `enabled: false` (and nothing else) while
 * the module is off, so the console can show "In Apps before it is added".
 */
export async function moduleIsOn(a: Caller): Promise<boolean> {
  return gate.moduleOn("mediaday", a.tenantID);
}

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
    throw coded.invalidArgument("mediaday_invalid_id", `not a valid ${kind} id`);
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
    throw coded.invalidArgument("mediaday_invalid_cursor", "invalid cursor");
  }
}

/** Trims `limit + 1` rows read to a page and builds the next cursor from the last kept row. */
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
