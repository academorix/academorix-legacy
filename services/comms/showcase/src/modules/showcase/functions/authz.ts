import { decodeCursor, encodeCursor, fromPublicId, pageLimit } from "@academorix/db";
import type { IdKind } from "@academorix/domain";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded } from "../../../../../../platform/service-kit/errors";
import { readOnlyError } from "../../../../../../platform/service-kit/read-only";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";

/*
 * showcase's shared endpoint helpers. Tenant and caller come from AuthData only (AGENTS.md rule
 * 10): no tenant, scope or permission is ever taken from a request.
 *
 *   editCaller()      tenantCaller + `showcase.edit` (make pieces, queue renders)
 *   publishCaller()   tenantCaller + restricted `showcase.publish` (owners and admins; never "*",
 *                     an API key or support access: support access strips it)
 *   assertModuleOn(a) failed_precondition `showcase_module_off` while the `showcase` module flag
 *                     is off for the caller's academy (also when the flag can't be read)
 *   moduleOnFor(t)    the same answer for a background job (the worker, the sweep)
 */

export type Caller = AuthData & { tenantID: string };

export const ACTOR = "Showcase";

export function editCaller(): Caller {
  const a = tenantCaller();
  if (!can(a, "showcase.edit", null))
    throw coded.permissionDenied("showcase_missing_permission", "missing permission showcase.edit");
  return a;
}

/** A write by an editor: refused while the academy is read-only. */
export function editWriter(): Caller {
  const a = editCaller();
  if (a.tenantReadOnly === true) throw readOnlyError();
  return a;
}

export function publishCaller(): Caller {
  const a = tenantCaller();
  if (a.tenantReadOnly === true) throw readOnlyError();
  if (!can(a, "showcase.publish", null))
    throw coded.permissionDenied(
      "showcase_publish_permission",
      "Only the academy's owners and admins publish Showcase pieces",
    );
  return a;
}

/** The server's answer for the screen: may this member publish (AGENTS.md rule 5). */
export const mayPublish = (a: AuthData): boolean => can(a, "showcase.publish", null);

// --- the module gate ----------------------------------------------------------------------------

const MODULE_TTL_MS = 30_000;
const moduleCache = new Map<string, { on: boolean; at: number }>();

/** Clears the gate's short-lived answers (tests). */
export function _resetModuleCache(): void {
  moduleCache.clear();
}

async function flagOn(key: string, authData: AuthData): Promise<boolean> {
  const hit = moduleCache.get(key);
  if (hit && Date.now() - hit.at < MODULE_TTL_MS) return hit.on;
  let on: boolean;
  try {
    on = (await config.moduleFlag({ key: "showcase" }, { authData })).on;
  } catch {
    on = false;
  }
  moduleCache.set(key, { on, at: Date.now() });
  if (moduleCache.size > 5000) {
    const first = moduleCache.keys().next();
    if (!first.done) moduleCache.delete(first.value);
  }
  return on;
}

export async function assertModuleOn(a: Caller): Promise<void> {
  if (!(await flagOn(`${a.tenantID}\u0000${a.userID}`, a)))
    throw coded.failedPrecondition(
      "showcase_module_off",
      "Showcase isn't switched on for this academy",
    );
}

/** The flag for a background job: the academy's own answer, read as the system. */
export async function moduleOnFor(tenantId: string): Promise<boolean> {
  return flagOn(`${tenantId}\u0000system`, systemAuth(tenantId));
}

export const systemAuth = (tenantId: string): AuthData =>
  authAs({ tenantID: tenantId, name: ACTOR });

// --- audit + ids --------------------------------------------------------------------------------

/** The academy root among the caller's granted paths (first segment, sorted), or "". */
export function auditScopePath(a: Pick<AuthData, "grantedPaths">): string {
  const roots = [...new Set(a.grantedPaths.map((p) => p.split(".")[0] ?? "").filter(Boolean))];
  return roots.sort()[0] ?? "";
}

/** The id when it is a public id of `kind`; anything else is `invalid_argument`. */
export function checkId(kind: IdKind, id: string): string {
  try {
    fromPublicId(kind, id);
  } catch {
    throw coded.invalidArgument("showcase_invalid_id", `not a valid ${kind} id`);
  }
  return id;
}

/** A node at or below `base` (dot paths). */
export const atOrBelow = (path: string, base: string): boolean =>
  base === "" || path === base || path.startsWith(`${base}.`);

// --- paging -------------------------------------------------------------------------------------

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const limitOf = (limit: number | null | undefined): number => pageLimit(limit);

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
    throw coded.invalidArgument("showcase_invalid_cursor", "invalid cursor");
  }
}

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
