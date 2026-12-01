import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RLS_STATE_SQL } from "@academorix/db";
import { describe, expect, it } from "vitest";

/*
 * The deploy roll ledger's row security as the config migrations write it (ACA-2630 r7, 30 Nov 2026; pure, no
 * database). Tables: migrations/4_deploy_roll_ledger.up.sql and migrations/5_deploy_roll_retires.up.sql (ACA-2851).
 * deploy-guard.test.ts holds the migrated database to the same policy list under `encore test` (pg_policies).
 *
 * The three ledger tables are platform tables, not tenant data: no `tenant_id`, and no academy ever reads them. Their
 * row security is RLS ENABLE + FORCE with PERMISSIVE policies keyed ONLY on the ledger store's own setting,
 * `app.deploy_ledger` (deploy-ledger-store.ts `inLedgerTx`, the only place that sets it). So they carry NO tenant policy,
 * and must not: a policy on `app.tenant_id` (the platform's tenant-table template, `tenantTableSql` in @academorix/db,
 * which is what `RLS_STATE_SQL`'s `has_policy` column looks for) would be a second permissive policy, OR-ed with these,
 * and would open the ledger to any tenant-scoped query of the config service; an `app.bypass_rls` policy would do the
 * same for every migration-bypass transaction. deploy-guard.test.ts asked for `has_policy: true` on these tables, which
 * no correct migration can satisfy; it now asks for `has_policy: false` AND the exact policy set.
 *
 * The contract lives in this test file on purpose: deploy-ledger.test.ts ("wiring") allows no source file but the
 * store to name the setting. Every rule has a planted mutation below that the checker must catch.
 */

/** The ledger's three tables, in name order. */
const LEDGER_TABLES = ["deploy_roll_retires", "deploy_roll_trees", "deploy_rolls"] as const;

/** One of the ledger's three tables. */
type LedgerTable = (typeof LEDGER_TABLES)[number];

/** The one setting every ledger policy is keyed on (set only by deploy-ledger-store.ts). */
const LEDGER_SETTING = "app.deploy_ledger";

/** One policy the migrations create on a ledger table: which statement it admits and under which modes. */
interface LedgerPolicy {
  /** The policy's name, as in `pg_policies.policyname`. */
  readonly name: string;
  /** The table it is on. */
  readonly table: LedgerTable;
  /** The one statement it admits (`pg_policies.cmd`); no policy admits UPDATE, DELETE or ALL. */
  readonly command: "SELECT" | "INSERT";
  /** The `app.deploy_ledger` values it admits, sorted. */
  readonly modes: readonly string[];
}

/**
 * Every policy on the ledger tables, exactly: migration 4 (records and trees: read under `read` / `write`, insert under
 * `write`) and migration 5 (retires: read under `read` / `write` / `retire`, insert under `retire`; records also
 * readable under `retire`, to bind a retire to one). All PERMISSIVE. Sorted by table, then name.
 */
const LEDGER_POLICIES: readonly LedgerPolicy[] = [
  {
    name: "deploy_roll_retires_append",
    table: "deploy_roll_retires",
    command: "INSERT",
    modes: ["retire"],
  },
  {
    name: "deploy_roll_retires_read",
    table: "deploy_roll_retires",
    command: "SELECT",
    modes: ["read", "retire", "write"],
  },
  {
    name: "deploy_roll_trees_append",
    table: "deploy_roll_trees",
    command: "INSERT",
    modes: ["write"],
  },
  {
    name: "deploy_roll_trees_read",
    table: "deploy_roll_trees",
    command: "SELECT",
    modes: ["read", "write"],
  },
  { name: "deploy_rolls_append", table: "deploy_rolls", command: "INSERT", modes: ["write"] },
  { name: "deploy_rolls_read", table: "deploy_rolls", command: "SELECT", modes: ["read", "write"] },
  {
    name: "deploy_rolls_read_for_retire",
    table: "deploy_rolls",
    command: "SELECT",
    modes: ["retire"],
  },
];

/** A `CREATE POLICY` statement as written in a migration. */
interface WrittenPolicy {
  readonly name: string;
  readonly table: string;
  /** `PERMISSIVE` unless the statement says `AS RESTRICTIVE`. */
  readonly kind: "PERMISSIVE" | "RESTRICTIVE";
  /** `ALL` unless the statement names one command. */
  readonly command: string;
  /** The `USING` expression, whitespace collapsed; empty when absent. */
  readonly using: string;
  /** The `WITH CHECK` expression, whitespace collapsed; empty when absent. */
  readonly check: string;
}

/** What one migration does to row security: the policies it creates and every other RLS statement it runs. */
interface MigrationRls {
  /** `CREATE POLICY` statements. */
  readonly policies: readonly WrittenPolicy[];
  /** `ALTER TABLE <t> ENABLE ROW LEVEL SECURITY` / `FORCE ROW LEVEL SECURITY`, as `[table, "ENABLE" | "FORCE"]`. */
  readonly turnedOn: readonly (readonly [string, "ENABLE" | "FORCE"])[];
  /** Anything that weakens row security: DISABLE, NO FORCE, DROP POLICY, ALTER POLICY (the statement, collapsed). */
  readonly weakened: readonly (readonly [string, string])[];
}

/** The SQL's statements, comments and dollar-quoted bodies removed, whitespace collapsed. */
function statementsOf(sql: string): string[] {
  return sql
    .replace(/\$\$[\s\S]*?\$\$/g, "$$$$")
    .replace(/--[^\n]*/g, " ")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 0);
}

const IDENT = String.raw`"?([A-Za-z_][A-Za-z0-9_]*)"?`;
const CREATE_POLICY = new RegExp(
  String.raw`^CREATE POLICY ${IDENT} ON (?:public\.)?${IDENT}` +
    String.raw`(?: AS (PERMISSIVE|RESTRICTIVE))?(?: FOR (ALL|SELECT|INSERT|UPDATE|DELETE))?(?: TO [^()]+?)?` +
    String.raw`(?: USING \((.*?)\))?(?: WITH CHECK \((.*)\))?$`,
  "i",
);
const TURN_ON = new RegExp(
  String.raw`^ALTER TABLE (?:ONLY )?(?:IF EXISTS )?(?:public\.)?${IDENT} (ENABLE|FORCE) ROW LEVEL SECURITY$`,
  "i",
);
const WEAKEN_TABLE = new RegExp(
  String.raw`^ALTER TABLE (?:ONLY )?(?:IF EXISTS )?(?:public\.)?${IDENT} (?:DISABLE|NO FORCE) ROW LEVEL SECURITY$`,
  "i",
);
const WEAKEN_POLICY = new RegExp(
  String.raw`^(?:DROP|ALTER) POLICY (?:IF EXISTS )?${IDENT} ON (?:public\.)?${IDENT}\b`,
  "i",
);
const DROP_TABLE = new RegExp(String.raw`^DROP TABLE (?:IF EXISTS )?(?:public\.)?${IDENT}\b`, "i");

/**
 * Reads one migration's row-security statements. A `CREATE POLICY` this reader cannot parse is reported as weakening
 * (under its own text), so an unexpected shape never passes silently.
 */
function migrationRls(sql: string): MigrationRls {
  const policies: WrittenPolicy[] = [];
  const turnedOn: (readonly [string, "ENABLE" | "FORCE"])[] = [];
  const weakened: (readonly [string, string])[] = [];
  for (const s of statementsOf(sql)) {
    const on = TURN_ON.exec(s);
    if (on?.[1] && on[2]) {
      turnedOn.push([on[1], on[2].toUpperCase() === "FORCE" ? "FORCE" : "ENABLE"]);
      continue;
    }
    const off = WEAKEN_TABLE.exec(s);
    if (off?.[1]) {
      weakened.push([off[1], s]);
      continue;
    }
    const changed = WEAKEN_POLICY.exec(s);
    if (changed?.[2]) {
      weakened.push([changed[2], s]);
      continue;
    }
    const dropped = DROP_TABLE.exec(s);
    if (dropped?.[1]) {
      weakened.push([dropped[1], s]);
      continue;
    }
    if (/^CREATE POLICY\b/i.test(s)) {
      const p = CREATE_POLICY.exec(s);
      if (!p?.[1] || !p[2]) {
        weakened.push(["(unparsed policy)", s]);
        continue;
      }
      policies.push({
        name: p[1],
        table: p[2],
        kind: (p[3] ?? "PERMISSIVE").toUpperCase() === "RESTRICTIVE" ? "RESTRICTIVE" : "PERMISSIVE",
        command: (p[4] ?? "ALL").toUpperCase(),
        using: (p[5] ?? "").trim(),
        check: (p[6] ?? "").trim(),
      });
    }
  }
  return { policies, turnedOn, weakened };
}

const MODE_EXPRESSION = new RegExp(
  String.raw`^current_setting\('${LEDGER_SETTING.replace(".", String.raw`\.`)}', true\)` +
    String.raw` (?:= '([a-z]+)'|IN \(((?:'[a-z]+'(?:, )?)+)\))$`,
);

/**
 * The modes a written ledger policy expression admits, sorted: the expression must be exactly
 * `current_setting('app.deploy_ledger', true) = '<mode>'` or `… IN ('<mode>', …)`. Anything else (another setting, a
 * tenant id, a bypass, an OR) answers `undefined`.
 */
function writtenModes(expression: string): string[] | undefined {
  const m = MODE_EXPRESSION.exec(expression.trim());
  if (!m) return undefined;
  if (m[1]) return [m[1]];
  return [...(m[2] ?? "").matchAll(/'([a-z]+)'/g)].map((x) => x[1] ?? "").sort();
}

/** Whether a table name is one of the ledger's three tables. */
const isLedgerTable = (t: string): t is LedgerTable => LEDGER_TABLES.some((x) => x === t);

const TENANT_COLUMN = new RegExp(
  String.raw`^(?:CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?${IDENT} \(.*\btenant_id\b|` +
    String.raw`ALTER TABLE (?:ONLY )?(?:IF EXISTS )?(?:public\.)?${IDENT} .*\bADD (?:COLUMN )?(?:IF NOT EXISTS )?"?tenant_id\b)`,
  "i",
);

/** The number a migration file starts with (`4_deploy_roll_ledger.up.sql` → 4). */
const numberOf = (file: string): number => Number(/^(\d+)_/.exec(file)?.[1] ?? Number.NaN);

/**
 * Every way the config migrations break the ledger's row-security contract, in migration order (empty = kept):
 *   - a ledger table not turned ENABLE or not turned FORCE;
 *   - any statement that weakens it afterwards (DISABLE, NO FORCE, DROP / ALTER POLICY, DROP TABLE) or a policy this
 *     reader cannot parse, on a ledger table;
 *   - a policy on a ledger table that is RESTRICTIVE, admits another command than SELECT / INSERT, has the clause of
 *     the other command, or reads anything but `app.deploy_ledger` (a tenant id, a bypass, another setting);
 *   - a policy missing from, added to or admitting other modes than `LEDGER_POLICIES`;
 *   - a `tenant_id` column on a ledger table.
 * `files` are `[file name, SQL]`; they are read in the order of their numbers.
 */
function ledgerRlsViolations(files: readonly (readonly [string, string])[]): string[] {
  const problems: string[] = [];
  const on = new Map<string, Set<string>>();
  const found = new Map<string, LedgerPolicy>();
  const ordered = [...files].sort((a, b) => numberOf(a[0]) - numberOf(b[0]));
  for (const [file, sql] of ordered) {
    const rls = migrationRls(sql);
    for (const [table, how] of rls.turnedOn) on.set(table, (on.get(table) ?? new Set()).add(how));
    for (const [table, statement] of rls.weakened)
      if (isLedgerTable(table) || LEDGER_TABLES.some((t) => statement.includes(t)))
        problems.push(`${file}: weakens row security on ${table}: ${statement}`);
    for (const p of rls.policies) {
      if (!isLedgerTable(p.table)) continue;
      const where = `${file}: policy ${p.name} on ${p.table}`;
      if (p.kind !== "PERMISSIVE") problems.push(`${where} is ${p.kind}`);
      if (p.command !== "SELECT" && p.command !== "INSERT") {
        problems.push(`${where} admits ${p.command}`);
        continue;
      }
      const [own, other] = p.command === "SELECT" ? [p.using, p.check] : [p.check, p.using];
      if (other) problems.push(`${where} carries the other command's clause: ${other}`);
      const modes = writtenModes(own);
      if (!modes) {
        problems.push(
          `${where} reads something other than ${LEDGER_SETTING}: ${own || "(nothing)"}`,
        );
        continue;
      }
      if (found.has(p.name)) problems.push(`${where} is created twice`);
      found.set(p.name, { name: p.name, table: p.table, command: p.command, modes });
    }
    for (const s of statementsOf(sql)) {
      const m = TENANT_COLUMN.exec(s);
      const table = m?.[1] ?? m?.[2];
      if (table && isLedgerTable(table)) problems.push(`${file}: ${table} gets a tenant_id column`);
    }
  }
  for (const t of LEDGER_TABLES) {
    const how = on.get(t) ?? new Set();
    if (!how.has("ENABLE")) problems.push(`${t}: row security is never ENABLEd`);
    if (!how.has("FORCE")) problems.push(`${t}: row security is never FORCEd`);
  }
  for (const want of LEDGER_POLICIES) {
    const got = found.get(want.name);
    if (!got) problems.push(`policy ${want.name} on ${want.table} is missing`);
    else if (JSON.stringify(got) !== JSON.stringify(want))
      problems.push(
        `policy ${want.name} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`,
      );
  }
  for (const name of found.keys())
    if (!LEDGER_POLICIES.some((p) => p.name === name))
      problems.push(`policy ${name} is not in LEDGER_POLICIES`);
  return problems;
}

/** This folder (platform/config). */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "../database/migrations");
const files = (): [string, string][] =>
  readdirSync(MIGRATIONS)
    .filter((n) => n.endsWith(".up.sql"))
    .map((n): [string, string] => [n, readFileSync(join(MIGRATIONS, n), "utf8")]);

/** A planted migration's name: numbered above every real one. */
const PLANTED = `${Math.max(...files().map(([n]) => Number(/^(\d+)_/.exec(n)?.[1] ?? 0))) + 1}_planted.up.sql`;

/** The real migrations plus one more, numbered above every one of them. */
const plus = (sql: string): [string, string][] => [...files(), [PLANTED, sql]];

/** The real migrations with one statement of one file replaced. */
const editing = (file: string, from: string, to: string): [string, string][] =>
  files().map(([n, sql]): [string, string] => {
    if (n !== file) return [n, sql];
    expect(sql).toContain(from);
    return [n, sql.replace(from, to)];
  });

describe("deploy roll ledger row security (migrations)", () => {
  it("the config migrations keep the contract: ENABLE + FORCE, exactly the listed policies, no tenant column", () => {
    expect(ledgerRlsViolations(files())).toEqual([]);
  });

  it("deploy-guard.test.ts holds the migrated database to this same list, entry for entry", () => {
    // Whitespace and the formatter's trailing commas removed: only the entries are compared.
    const guard = readFileSync(join(HERE, "deploy-guard.test.ts"), "utf8")
      .replace(/\s+/g, "")
      .replace(/,([}\]])/g, "$1");
    const block = /constLEDGER_POLICIES=\[(.*?)\];/.exec(guard)?.[1] ?? "";
    const entries = LEDGER_POLICIES.map(
      (p) =>
        `{table:"${p.table}",name:"${p.name}",command:"${p.command}",modes:[${p.modes.map((m) => `"${m}"`).join(",")}]}`,
    );
    expect(block.replace(/,$/, "")).toBe(entries.join(","));
  });

  it("the contract lists every ledger table's policies, keyed only on app.deploy_ledger, none a tenant or bypass policy", () => {
    expect([...new Set(LEDGER_POLICIES.map((p) => p.table))].sort()).toEqual([...LEDGER_TABLES]);
    // RLS_STATE_SQL's has_policy is a policy whose expression names app.tenant_id: false for every ledger table.
    expect(RLS_STATE_SQL).toMatch(/p\.qual LIKE '%app\.tenant_id%'\) AS has_policy/);
    const written = files().flatMap(([, sql]) => migrationRls(sql).policies);
    const onLedger = written.filter((p) => isLedgerTable(p.table));
    expect(onLedger.map((p) => p.name).sort()).toEqual(LEDGER_POLICIES.map((p) => p.name).sort());
    for (const p of onLedger) expect(`${p.using} ${p.check}`).not.toMatch(/tenant_id|bypass_rls/);
  });

  it("reads a mode expression only when it names app.deploy_ledger and nothing else", () => {
    expect(writtenModes("current_setting('app.deploy_ledger', true) IN ('write', 'read')")).toEqual(
      ["read", "write"],
    );
    expect(writtenModes("current_setting('app.deploy_ledger', true) = 'retire'")).toEqual([
      "retire",
    ]);
    expect(writtenModes("current_setting('app.tenant_id', true) = 'read'")).toBeUndefined();
    expect(
      writtenModes(
        "current_setting('app.deploy_ledger', true) = 'read' OR current_setting('app.bypass_rls', true) = 'on'",
      ),
    ).toBeUndefined();
  });

  describe("every rule catches its mutation", () => {
    it("a later migration lifting FORCE or ENABLE", () => {
      expect(
        ledgerRlsViolations(plus("ALTER TABLE deploy_rolls NO FORCE ROW LEVEL SECURITY;")),
      ).toEqual([
        `${PLANTED}: weakens row security on deploy_rolls: ALTER TABLE deploy_rolls NO FORCE ROW LEVEL SECURITY`,
      ]);
      expect(
        ledgerRlsViolations(plus("ALTER TABLE deploy_roll_retires DISABLE ROW LEVEL SECURITY;")),
      ).toHaveLength(1);
    });

    it("FORCE or ENABLE never written", () => {
      expect(
        ledgerRlsViolations(
          editing(
            "4_deploy_roll_ledger.up.sql",
            "ALTER TABLE deploy_roll_trees FORCE ROW LEVEL SECURITY;",
            "",
          ),
        ),
      ).toEqual(["deploy_roll_trees: row security is never FORCEd"]);
      expect(
        ledgerRlsViolations(
          editing(
            "5_deploy_roll_retires.up.sql",
            "ALTER TABLE deploy_roll_retires ENABLE ROW LEVEL SECURITY;",
            "",
          ),
        ),
      ).toEqual(["deploy_roll_retires: row security is never ENABLEd"]);
    });

    it("a tenant policy (permissive, OR-ed with the ledger's) added to a ledger table", () => {
      const out = ledgerRlsViolations(
        plus(
          "CREATE POLICY deploy_rolls_tenant ON deploy_rolls USING (tenant_id = current_setting('app.tenant_id', true)::uuid);",
        ),
      );
      expect(out).toEqual([`${PLANTED}: policy deploy_rolls_tenant on deploy_rolls admits ALL`]);
      expect(
        ledgerRlsViolations(
          plus(
            "CREATE POLICY deploy_rolls_tenant_read ON deploy_rolls FOR SELECT USING (tenant_id = current_setting('app.tenant_id', true)::uuid);",
          ),
        ),
      ).toEqual([
        `${PLANTED}: policy deploy_rolls_tenant_read on deploy_rolls reads something other than app.deploy_ledger: tenant_id = current_setting('app.tenant_id', true)::uuid`,
      ]);
    });

    it("a bypass policy added to a ledger table", () => {
      expect(
        ledgerRlsViolations(
          plus(
            "CREATE POLICY deploy_roll_trees_bypass ON deploy_roll_trees FOR SELECT USING (current_setting('app.bypass_rls', true) = 'on');",
          ),
        ),
      ).toEqual([
        `${PLANTED}: policy deploy_roll_trees_bypass on deploy_roll_trees reads something other than app.deploy_ledger: current_setting('app.bypass_rls', true) = 'on'`,
      ]);
    });

    it("an extra mode on an existing policy, or an extra policy keyed on the ledger setting", () => {
      expect(
        ledgerRlsViolations(
          editing(
            "4_deploy_roll_ledger.up.sql",
            "CREATE POLICY deploy_rolls_append ON deploy_rolls FOR INSERT\n  WITH CHECK (current_setting('app.deploy_ledger', true) = 'write');",
            "CREATE POLICY deploy_rolls_append ON deploy_rolls FOR INSERT\n  WITH CHECK (current_setting('app.deploy_ledger', true) IN ('write', 'retire'));",
          ),
        ),
      ).toEqual([
        'policy deploy_rolls_append is {"name":"deploy_rolls_append","table":"deploy_rolls","command":"INSERT","modes":["retire","write"]}, expected {"name":"deploy_rolls_append","table":"deploy_rolls","command":"INSERT","modes":["write"]}',
      ]);
      expect(
        ledgerRlsViolations(
          plus(
            "CREATE POLICY deploy_roll_retires_more ON deploy_roll_retires FOR SELECT USING (current_setting('app.deploy_ledger', true) = 'read');",
          ),
        ),
      ).toEqual(["policy deploy_roll_retires_more is not in LEDGER_POLICIES"]);
    });

    it("a policy that admits UPDATE or DELETE, or is restrictive, or carries the other clause", () => {
      expect(
        ledgerRlsViolations(
          plus(
            "CREATE POLICY deploy_rolls_fix ON deploy_rolls FOR UPDATE USING (current_setting('app.deploy_ledger', true) = 'write');",
          ),
        ),
      ).toEqual([`${PLANTED}: policy deploy_rolls_fix on deploy_rolls admits UPDATE`]);
      expect(
        ledgerRlsViolations(
          editing(
            "5_deploy_roll_retires.up.sql",
            "CREATE POLICY deploy_rolls_read_for_retire ON deploy_rolls FOR SELECT",
            "CREATE POLICY deploy_rolls_read_for_retire ON deploy_rolls AS RESTRICTIVE FOR SELECT",
          ),
        ),
      ).toEqual([
        "5_deploy_roll_retires.up.sql: policy deploy_rolls_read_for_retire on deploy_rolls is RESTRICTIVE",
      ]);
      expect(
        ledgerRlsViolations(
          editing(
            "4_deploy_roll_ledger.up.sql",
            "CREATE POLICY deploy_roll_trees_append ON deploy_roll_trees FOR INSERT\n",
            "CREATE POLICY deploy_roll_trees_append ON deploy_roll_trees FOR INSERT USING (true)\n",
          ),
        ),
      ).toEqual([
        "4_deploy_roll_ledger.up.sql: policy deploy_roll_trees_append on deploy_roll_trees carries the other command's clause: true",
      ]);
    });

    it("a policy dropped, changed or never written, or the table dropped", () => {
      expect(
        ledgerRlsViolations(
          plus("DROP POLICY IF EXISTS deploy_roll_retires_read ON deploy_roll_retires;"),
        ),
      ).toEqual([
        `${PLANTED}: weakens row security on deploy_roll_retires: DROP POLICY IF EXISTS deploy_roll_retires_read ON deploy_roll_retires`,
      ]);
      expect(
        ledgerRlsViolations(plus("ALTER POLICY deploy_rolls_read ON deploy_rolls USING (true);")),
      ).toHaveLength(1);
      expect(
        ledgerRlsViolations(
          editing(
            "5_deploy_roll_retires.up.sql",
            "CREATE POLICY deploy_rolls_read_for_retire ON deploy_rolls FOR SELECT\n  USING (current_setting('app.deploy_ledger', true) = 'retire');",
            "",
          ),
        ),
      ).toEqual(["policy deploy_rolls_read_for_retire on deploy_rolls is missing"]);
      expect(
        ledgerRlsViolations(plus("DROP TABLE IF EXISTS deploy_roll_trees CASCADE;")),
      ).toHaveLength(1);
    });

    it("a tenant_id column on a ledger table", () => {
      expect(
        ledgerRlsViolations(plus("ALTER TABLE deploy_rolls ADD COLUMN tenant_id uuid;")),
      ).toEqual([`${PLANTED}: deploy_rolls gets a tenant_id column`]);
    });
  });
});
