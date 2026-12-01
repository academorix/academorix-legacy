/*
 * The scope predicate: a row is visible when its `scope_path` sits at or under one of the
 * caller's granted paths.
 *
 * It is emitted as an OR-expansion — `(scope_path <@ $1::ltree OR scope_path <@ $2::ltree …)` —
 * which Postgres answers with a BitmapOr over one GiST index scan per path. The array-on-the-left
 * form (`$1::ltree[] @> scope_path`) has no GiST operator and always seq-scans, so it is never
 * used. No granted paths means `false`: nothing is visible. The EXPLAIN test
 * (services/platform/identity/iam/src/__tests__/scope-predicate.explain.test.ts) pins the plan.
 */

const LABEL = /^[A-Za-z0-9_]{1,256}$/;

export function isLtreePath(path: string): boolean {
  return path.length > 0 && path.length <= 65_535 && path.split(".").every((l) => LABEL.test(l));
}

export function assertLtreePath(path: string): string {
  if (!isLtreePath(path)) throw new Error("Not a valid scope path");
  return path;
}

export interface ScopePredicateOptions {
  /** Column holding the row's ltree path. Default `scope_path`. */
  column?: string;
  /** `pg` numbers placeholders `$n`; `knex` uses `?` (MikroORM raw fragments). Default `pg`. */
  placeholders?: "pg" | "knex";
  /** First `$n` index for `pg` placeholders. Default 1. */
  startIndex?: number;
}

export interface SqlFragment {
  sql: string;
  params: string[];
}

const COLUMN = /^(?:"?[A-Za-z_][A-Za-z0-9_]*"?\.)?"?[a-z_][a-z0-9_]*"?$/;

/** The OR-expanded ltree containment predicate for `paths` (deduplicated, validated). */
export function scopePredicate(
  paths: readonly string[],
  opts: ScopePredicateOptions = {},
): SqlFragment {
  const column = opts.column ?? "scope_path";
  if (!COLUMN.test(column))
    throw new Error(`scopePredicate: bad column name ${JSON.stringify(column)}`);
  const unique = [...new Set(paths.map(assertLtreePath))];
  // A path under another granted path adds nothing to the OR.
  const minimal = unique.filter((p) => !unique.some((q) => q !== p && p.startsWith(`${q}.`)));
  if (minimal.length === 0) return { sql: "false", params: [] };
  const start = opts.startIndex ?? 1;
  const terms = minimal.map((_, i) =>
    opts.placeholders === "knex" ? `${column} <@ ?::ltree` : `${column} <@ $${start + i}::ltree`,
  );
  return { sql: `(${terms.join(" OR ")})`, params: minimal };
}
