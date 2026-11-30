import type { MoveSpec } from "./account-merge";

/*
 * ACA-2777: a check of each service's `account-merged` move list against that service's own
 * migrations, as text (no database). Used by `account-merge-coverage.test.ts`, so a move that names
 * a table or column that does not exist, forgets the tenant column, or would break a unique key
 * fails CI before it ever runs.
 *
 * What it reads from the SQL: `CREATE TABLE` bodies (columns, inline `UNIQUE (…)` and
 * `PRIMARY KEY (…)`), `ALTER TABLE … ADD [COLUMN] [IF NOT EXISTS] …`, `ALTER TABLE … ADD
 * [CONSTRAINT x] PRIMARY KEY | UNIQUE (…)` and `CREATE UNIQUE INDEX … ON t (…)`. A unique key over an
 * expression (`lower(name)`, `(true)`) is left out: it never holds a user id.
 */

export interface TableShape {
  columns: Set<string>;
  /** Each unique key or primary key as its column names. */
  uniques: string[][];
}

const NOT_COLUMN = new Set([
  "constraint",
  "primary",
  "unique",
  "check",
  "foreign",
  "exclude",
  "like",
]);

const keyOf = (list: string): string[] | null => {
  const cols = list.split(",").map((c) => c.trim().replace(/"/g, ""));
  return cols.every((c) => /^[a-z_][a-z0-9_]*$/.test(c)) ? cols : null;
};

/** The closing parenthesis that matches the one at `open`, or -1. */
function closing(sql: string, open: number): number {
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    if (sql[i] === "(") depth++;
    else if (sql[i] === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Pure: every table's columns and unique keys, from a service's migrations in order. */
export function tablesOf(sql: string): Map<string, TableShape> {
  const text = sql.replace(/--[^\n]*/g, "");
  const tables = new Map<string, TableShape>();
  const shape = (name: string): TableShape => {
    const found = tables.get(name);
    if (found) return found;
    const made: TableShape = { columns: new Set(), uniques: [] };
    tables.set(name, made);
    return made;
  };
  const create = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;
  for (let m = create.exec(text); m; m = create.exec(text)) {
    const name = (m[1] ?? "").toLowerCase();
    const open = m.index + m[0].length - 1;
    const end = closing(text, open);
    if (end < 0) continue;
    const t = shape(name);
    const body = text.slice(open + 1, end);
    // Split on commas at depth 0.
    let depth = 0;
    let start = 0;
    const parts: string[] = [];
    for (let i = 0; i < body.length; i++) {
      if (body[i] === "(") depth++;
      else if (body[i] === ")") depth--;
      else if (body[i] === "," && depth === 0) {
        parts.push(body.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(body.slice(start));
    for (const raw of parts) {
      const part = raw.trim();
      const word = (part.match(/^"?([a-z_][a-z0-9_]*)"?/i)?.[1] ?? "").toLowerCase();
      if (!word) continue;
      if (!NOT_COLUMN.has(word)) {
        t.columns.add(word);
        if (/\bPRIMARY\s+KEY\b/i.test(part) || /\bUNIQUE\b/i.test(part)) t.uniques.push([word]);
        continue;
      }
      const key = part.match(/\b(?:PRIMARY\s+KEY|UNIQUE)\s*\(([^)]*)\)/i);
      const cols = key ? keyOf(key[1] ?? "") : null;
      if (cols) t.uniques.push(cols);
    }
  }
  const alter =
    /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?"?([a-z_][a-z0-9_]*)"?\s+([^;]*);/gi;
  for (let m = alter.exec(text); m; m = alter.exec(text)) {
    const t = shape((m[1] ?? "").toLowerCase());
    const rest = m[2] ?? "";
    const addCol = /ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?/gi;
    for (let a = addCol.exec(rest); a; a = addCol.exec(rest)) {
      const col = (a[1] ?? "").toLowerCase();
      if (!NOT_COLUMN.has(col)) t.columns.add(col);
    }
    const addKey =
      /ADD\s+(?:CONSTRAINT\s+[a-z_][a-z0-9_]*\s+)?(?:PRIMARY\s+KEY|UNIQUE)\s*\(([^)]*)\)/gi;
    for (let a = addKey.exec(rest); a; a = addKey.exec(rest)) {
      const cols = keyOf(a[1] ?? "");
      if (cols) t.uniques.push(cols);
    }
  }
  const index =
    /CREATE\s+UNIQUE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?[a-z_][a-z0-9_]*\s+ON\s+(?:ONLY\s+)?"?([a-z_][a-z0-9_]*)"?\s*\(([^;]*?)\)\s*(?:WHERE[^;]*)?;/gi;
  for (let m = index.exec(text); m; m = index.exec(text)) {
    const cols = keyOf(m[2] ?? "");
    if (cols) shape((m[1] ?? "").toLowerCase()).uniques.push(cols);
  }
  return tables;
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/**
 * Pure: what is wrong with one move against the tables, as sentences (empty: nothing). A move:
 * its table and column exist; a tenant table has `tenant_id` (a global one says so); a declared
 * unique key is a real one (with or without `tenant_id`); and a move with no declared unique key
 * touches a column that no unique key holds (moving it could collide with A's row).
 */
export function moveProblems(spec: MoveSpec, tables: Map<string, TableShape>): string[] {
  const where = `${spec.table}.${spec.column}`;
  const t = tables.get(spec.table);
  if (!t) return [`${where}: no table ${spec.table}`];
  const out: string[] = [];
  if (!t.columns.has(spec.column)) out.push(`${where}: no column ${spec.column}`);
  if (!spec.global && !t.columns.has("tenant_id"))
    out.push(`${where}: no tenant_id (mark it global)`);
  const holds = spec.holds ?? "uuid";
  if (holds === "uuid_array" || holds === "public_array") return out;
  const withUser = t.uniques.filter((k) => k.includes(spec.column));
  const bare = (k: readonly string[]) => k.filter((c) => c !== "tenant_id");
  if (spec.unique) {
    const want = [spec.column, ...spec.unique];
    if (!withUser.some((k) => sameSet(bare(k), want) || sameSet(k, want)))
      out.push(`${where}: no unique key (${want.join(", ")})`);
  } else if (withUser.length > 0) {
    out.push(
      `${where}: a unique key holds it (${withUser.map((k) => k.join(", ")).join(" | ")}); declare it`,
    );
  }
  return out;
}
