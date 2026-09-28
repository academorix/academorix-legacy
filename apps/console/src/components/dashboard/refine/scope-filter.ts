import type { AcademorixClient } from "@academorix/api";
import { isWithin } from "@academorix/domain";
import type { BaseRecord } from "@refinedev/core";

/*
 * The header scope switcher's filter for Refine lists. The active scope's ltree path arrives
 * as `meta.scopePath` (or the console-wide active scope); a row is kept when any scope it
 * carries — its own path, a team, a branch, an organization — sits inside that path. Rows
 * with no scope (tenant-level records) are always kept.
 *
 * Client-side until the API takes the scope as a validated `X-Scope-Path` header; the scope
 * is a view filter within the caller's grants, never an authorization input.
 */

export interface ScopeIndex {
  /** scope id / team id → ltree path. */
  pathOf(id: string): string | undefined;
}

/** Builds the id → path index from the structure read model (fixture-sized, cached per call). */
export async function scopeIndex(api: AcademorixClient): Promise<ScopeIndex> {
  const [tenancy, structure] = await Promise.all([
    api.tenancy(),
    api.adminStructure().catch(() => null),
  ]);
  const paths = new Map<string, string>();
  for (const n of tenancy.scopes) paths.set(n.id, n.path);
  for (const o of structure?.organizations ?? [])
    for (const b of o.branches) for (const t of b.teams) paths.set(t.team.id, t.team.scopePath);
  return { pathOf: (id) => paths.get(id) };
}

const ID_FIELDS = ["scopeId", "branchScopeId", "organizationScopeId", "teamId"] as const;

/** Every scope path a row points at (recursing one level into nested objects and arrays). */
export function rowScopePaths(row: unknown, index: ScopeIndex, depth = 0): string[] {
  if (!row || typeof row !== "object" || depth > 2) return [];
  if (Array.isArray(row)) return row.flatMap((r) => rowScopePaths(r, index, depth + 1));
  const r = row as Record<string, unknown>;
  const out: string[] = [];
  if (typeof r.scopePath === "string") out.push(r.scopePath);
  for (const f of ID_FIELDS) {
    const v = r[f];
    const p = typeof v === "string" ? index.pathOf(v) : undefined;
    if (p) out.push(p);
  }
  // A team reference ({ id: "tea_…" }) or a scope node ({ id: "scp_…" }).
  if (typeof r.id === "string" && (r.id.startsWith("tea_") || r.id.startsWith("scp_"))) {
    const p = index.pathOf(r.id);
    if (p) out.push(p);
  }
  for (const key of [
    "team",
    "teams",
    "branch",
    "branches",
    "event",
    "organization",
    "enrollments",
  ]) {
    if (key in r) out.push(...rowScopePaths(r[key], index, depth + 1));
  }
  return out;
}

/** Keeps rows inside `scopePath`; rows that carry no scope stay (tenant-level records). */
export function filterRowsToScope<T extends BaseRecord>(
  rows: readonly T[],
  scopePath: string,
  index: ScopeIndex,
): T[] {
  return rows.filter((row) => {
    const paths = rowScopePaths(row, index);
    return (
      paths.length === 0 || paths.some((p) => isWithin(p, scopePath) || isWithin(scopePath, p))
    );
  });
}
