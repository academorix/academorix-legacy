/*
 * The config "no migration inserts data" guard (`migrations.test.ts` runs it on every config
 * migration; `migration-data-guard.test.ts` holds it to its rules with fixtures).
 *
 * Production carries no seeded configuration: an absent row is the built-in default. A config
 * migration therefore writes no data, with exactly one exception the CTO ruled on 28 Nov 2026
 * (logged on FIG-88): the owner's "all on now" decision, named here by its exact file name, which
 * may only INSERT into the global flag overrides and their history. Any further exception needs a
 * new CTO ruling recorded on FIG-88 before it is added to this list.
 */

/** Exact migration file name → the only tables it may INSERT into. */
export const DATA_MIGRATION_ALLOWLIST: ReadonlyMap<string, readonly string[]> = new Map([
  ["3_owner_all_on_2026_11_28.up.sql", ["flag_overrides_global", "override_history"]],
]);

/** Statements that write data other than an INSERT: refused in every config migration. */
const OTHER_WRITES: readonly { name: string; pattern: RegExp }[] = [
  { name: "UPDATE", pattern: /\bUPDATE\s+[\w."]+\s+SET\b/i },
  { name: "DELETE", pattern: /\bDELETE\s+FROM\b/i },
  { name: "TRUNCATE", pattern: /(^|;)\s*TRUNCATE\b/im },
  { name: "COPY", pattern: /\bCOPY\s+[\w."]+/i },
  { name: "MERGE", pattern: /\bMERGE\s+INTO\b/i },
  { name: "DO UPDATE", pattern: /\bON\s+CONFLICT\b[^;]*?\bDO\s+UPDATE\b/i },
];

/** The SQL without its comments, so a table named in a comment never counts. */
function withoutComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--.*$/gm, "");
}

/** The tables a migration INSERTs into, unquoted and lower-cased, in order of appearance. */
export function insertTargets(sql: string): string[] {
  return [...withoutComments(sql).matchAll(/\bINSERT\s+INTO\s+("[^"]+"|[\w.]+)/gi)].map((m) =>
    (m[1] ?? "").replace(/"/g, "").toLowerCase(),
  );
}

/**
 * Why a config migration breaks the guard, one line per problem; empty when it writes no data, or
 * when it is the allow-listed file and INSERTs only into its allowed tables.
 */
export function dataWriteViolations(fileName: string, sql: string): string[] {
  const body = withoutComments(sql);
  const problems = OTHER_WRITES.filter((w) => w.pattern.test(body)).map(
    (w) => `${fileName}: ${w.name} writes data`,
  );
  const targets = insertTargets(body);
  const allowed = DATA_MIGRATION_ALLOWLIST.get(fileName);
  if (!allowed) {
    for (const t of targets) problems.push(`${fileName}: INSERT INTO ${t} (not on the allow-list)`);
    return problems;
  }
  for (const t of targets)
    if (!allowed.includes(t)) problems.push(`${fileName}: INSERT INTO ${t} (not an allowed table)`);
  return problems;
}
