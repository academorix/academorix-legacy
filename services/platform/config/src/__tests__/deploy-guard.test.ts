import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";

import { rlsState } from "@academorix/backend-kit/schema-checks";
import { describe, expect, it } from "vitest";

import { db } from "../database/database";
import { configuredToken, deployDatabaseReads } from "../modules/deploy/actions/deploy-guard";
import {
  buildRoll,
  serveRecordRoll,
  type LedgerAuditLine,
  type RollSubmission,
} from "../modules/deploy/functions/deploy-ledger";
import {
  appendRetire,
  appendRoll,
  readRollPage,
} from "../modules/deploy/functions/deploy-ledger-store";
import type { NewRetire } from "../modules/deploy_retire/functions/deploy-retire";
import {
  fingerprintOf,
  keyMaterialOf,
} from "../modules/deploy_retire/functions/deploy-retire-signature";
import {
  readAll,
  serveDeployMigrations,
  type AuditLine,
} from "../modules/deploy/functions/deploy-migrations";
import { getOrm } from "../database/orm";

/**
 * Every policy the config migrations create on the ledger tables (ACA-2630 r7): its table, its name, the one command it
 * admits and the `app.deploy_ledger` modes it admits, sorted. The same list as deploy-ledger-rls.test.ts, which holds
 * the migrations' SQL to it (and says why these platform tables carry no tenant policy); this file holds the migrated
 * database to it. Sorted by table, then name.
 */
const LEDGER_POLICIES = [
  {
    table: "deploy_roll_retires",
    name: "deploy_roll_retires_append",
    command: "INSERT",
    modes: ["retire"],
  },
  {
    table: "deploy_roll_retires",
    name: "deploy_roll_retires_read",
    command: "SELECT",
    modes: ["read", "retire", "write"],
  },
  {
    table: "deploy_roll_trees",
    name: "deploy_roll_trees_append",
    command: "INSERT",
    modes: ["write"],
  },
  {
    table: "deploy_roll_trees",
    name: "deploy_roll_trees_read",
    command: "SELECT",
    modes: ["read", "write"],
  },
  { table: "deploy_rolls", name: "deploy_rolls_append", command: "INSERT", modes: ["write"] },
  { table: "deploy_rolls", name: "deploy_rolls_read", command: "SELECT", modes: ["read", "write"] },
  {
    table: "deploy_rolls",
    name: "deploy_rolls_read_for_retire",
    command: "SELECT",
    modes: ["retire"],
  },
];

/** One policy the migrated database holds on a ledger table (`pg_policies`), read in the shape of `LEDGER_POLICIES`. */
interface HeldPolicy {
  table: string;
  name: string;
  command: string;
  /** The quoted words of the admitted command's expression, sorted, comma-joined: its modes. */
  modes: string;
  permissive: string;
  /** The expression reads `current_setting('app.deploy_ledger', true)` once and nothing else (no tenant, no bypass, no OR). */
  ledgerOnly: boolean;
  /** The policy also carries the other command's clause (USING on an INSERT policy, WITH CHECK on a SELECT one). */
  otherClause: boolean;
}

const byTableThenName = (a: HeldPolicy, b: HeldPolicy) =>
  a.table === b.table ? (a.name < b.name ? -1 : 1) : a.table < b.table ? -1 : 1;

/** Every policy the migrated database holds on these ledger tables (ACA-2630 r7), read through `pg_policies`. */
async function ledgerPolicies(tables: readonly string[]): Promise<HeldPolicy[]> {
  const rows = await db.queryAll<HeldPolicy>`
    SELECT tablename AS table, policyname AS name, cmd AS command, permissive,
           array_to_string(ARRAY(
             SELECT m[1] FROM regexp_matches(coalesce(expr, ''), '''([a-z]+)''::text', 'g') AS r(m) ORDER BY 1
           ), ',') AS modes,
           ((SELECT count(*) FROM regexp_matches(coalesce(expr, ''), 'current_setting[(]', 'g')) = 1
             AND coalesce(expr, '') LIKE '%current_setting(''app.deploy_ledger''::text, true)%'
             AND coalesce(expr, '') !~* 'tenant_id|bypass_rls| OR ') AS "ledgerOnly",
           other IS NOT NULL AS "otherClause"
    FROM (
      SELECT p.tablename, p.policyname, p.cmd, p.permissive,
             CASE WHEN p.cmd = 'INSERT' THEN p.with_check ELSE p.qual END AS expr,
             CASE WHEN p.cmd = 'INSERT' THEN p.qual ELSE p.with_check END AS other
      FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename IN ('deploy_rolls', 'deploy_roll_trees', 'deploy_roll_retires')
    ) x`;
  return rows.filter((r) => tables.includes(r.table)).sort(byTableThenName);
}

/** `LEDGER_POLICIES` on these tables as `ledgerPolicies` reads them: exactly these, permissive, keyed on the ledger only. */
const expectedPolicies = (tables: readonly string[]): HeldPolicy[] =>
  LEDGER_POLICIES.filter((p) => tables.includes(p.table))
    .map((p) => ({
      ...p,
      modes: p.modes.join(","),
      permissive: "PERMISSIVE",
      ledgerOnly: true,
      otherClause: false,
    }))
    .sort(byTableThenName);

/*
 * `GET /internal/deploy/migrations` (ACA-2851) against the real test databases (encore test):
 * every database of the app answers with its migration versions and nothing else, and the
 * endpoint is closed while `DeployGuardToken` is unset (it always is under `encore test`).
 * The token rules, the refusals and the audit line are unit-tested in deploy-migrations.test.ts.
 */

const TEST_TOKEN = "encore-test-deploy-guard-token-0123456789abcdef";

describe("deploy migrations (real databases)", () => {
  it("is closed while the secret is unset: 404, nothing read, one refused audit line", async () => {
    expect(configuredToken()).toBeUndefined();
    const audits: AuditLine[] = [];
    let reads = 0;
    const answer = await serveDeployMigrations({
      header: TEST_TOKEN,
      configured: configuredToken(),
      admit: async () => true,
      databases: deployDatabaseReads.map((d) => ({
        name: d.name,
        read: () => {
          reads++;
          return d.read();
        },
      })),
      audit: (l) => audits.push(l),
      revision: "test",
    });
    expect(answer.status).toBe(404);
    expect(reads).toBe(0);
    expect(audits.map((a) => [a.outcome, a.reason])).toEqual([["refused", "unset"]]);
  });

  it("every database answers with versions only: sorted whole numbers, the highest, the dirty flag", async () => {
    const out = await readAll(deployDatabaseReads);
    expect(out.length).toBe(deployDatabaseReads.length);
    expect(out.length).toBeGreaterThanOrEqual(41);
    for (const database of out) {
      expect(Object.keys(database).sort()).toEqual([
        "dirty",
        "highest",
        "name",
        "state",
        "versions",
      ]);
      expect(database.state).toBe("read");
      expect(database.dirty).toBe(false);
      // Every database of this app has at least one migration, applied by encore test.
      expect(database.versions.length).toBeGreaterThan(0);
      for (const v of database.versions) expect(Number.isSafeInteger(v) && v >= 0).toBe(true);
      expect([...database.versions].sort((a, b) => a - b)).toEqual(database.versions);
      expect(database.highest).toBe(database.versions[database.versions.length - 1]);
    }
    expect(out.find((d) => d.name === "config")?.highest).toBeGreaterThanOrEqual(3);
  });

  it("with a configured token (injected here; never from a real secret) the right one is served", async () => {
    const audits: AuditLine[] = [];
    const answer = await serveDeployMigrations({
      header: TEST_TOKEN,
      configured: TEST_TOKEN,
      admit: async () => true,
      databases: deployDatabaseReads,
      audit: (l) => audits.push(l),
      revision: "test",
    });
    expect(answer.status).toBe(200);
    expect(Object.keys(answer.body)).toEqual(["databases"]);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.outcome).toBe("served");
    expect(audits[0]?.unreadable).toBe(0);
    expect(JSON.stringify(audits)).not.toContain(TEST_TOKEN);
  });
});

/*
 * The roll ledger (ACA-2851 r3) against the real config database (encore test; written, not run on box 1): closed
 * while the secret is unset, append + read back through the store, one record per deploy, append-only for everyone,
 * and RLS ENABLE + FORCE so that a query outside the store's transaction sees no row and writes none.
 */
describe("deploy roll ledger (real database)", () => {
  const SHA = "0123456789abcdef0123456789abcdef01234567";
  const H = (c: string) => c.repeat(64);
  const submission = (): RollSubmission => ({
    env: "test",
    sha: SHA,
    writer: "ci",
    databases: [{ name: "config", files: [{ file: "1_config.up.sql", sha256: H("a") }] }],
  });
  const roll = (deployId: string) =>
    buildRoll(submission(), { env: "test", revision: SHA, deployId }, [
      { name: "config", state: "read", versions: [4], highest: 4, dirty: false },
    ]);

  it("is closed while the secret is unset: 404, the body never read, nothing appended", async () => {
    expect(configuredToken()).toBeUndefined();
    const audits: LedgerAuditLine[] = [];
    let touched = 0;
    const answer = await serveRecordRoll({
      header: TEST_TOKEN,
      configured: configuredToken(),
      admit: async () => true,
      readBody: async () => {
        touched++;
        return { ok: true, text: JSON.stringify(submission()) };
      },
      running: { env: "test", revision: SHA, deployId: randomUUID() },
      knownDatabases: ["config"],
      stamp: async () => {
        touched++;
        return [];
      },
      append: async (r) => {
        touched++;
        return appendRoll(r);
      },
      audit: (l) => audits.push(l),
    });
    expect(answer.status).toBe(404);
    expect(touched).toBe(0);
    expect(audits.map((a) => [a.outcome, a.reason])).toEqual([["refused", "unset"]]);
  });

  it("appends one record per deploy and reads it back with its trees", async () => {
    const deployId = randomUUID();
    const first = await appendRoll(roll(deployId));
    expect(first.inserted).toBe(true);
    const again = await appendRoll(roll(deployId));
    expect(again).toEqual({ inserted: false, id: first.id, digest: first.digest });
    const page = await readRollPage(first.id - 1, 10);
    const mine = page.records.find((r) => r.id === first.id);
    expect(mine?.deployId).toBe(deployId);
    expect(mine?.databases).toEqual([
      {
        name: "config",
        tree: mine?.databases[0]?.tree,
        files: 1,
        applied: 4,
        dirty: false,
        state: "read",
      },
    ]);
    expect(page.trees.get(mine?.databases[0]?.tree ?? "")).toEqual([
      { file: "1_config.up.sql", sha256: H("a") },
    ]);
    expect(page.records.filter((r) => r.deployId === deployId)).toHaveLength(1);
  });

  it("is append-only for everyone: inside a write transaction a change or removal touches no row, a truncate fails", async () => {
    await appendRoll(roll(randomUUID()));
    // RLS has no policy that admits a change or a removal, so they reach no row; the triggers refuse them for a role
    // that bypasses RLS, and refuse TRUNCATE (which RLS does not cover) for everyone. A role without the privilege at all
    // is refused before either (`permission denied`): a refusal too.
    for (const statement of [
      "UPDATE deploy_rolls SET writer = 'box' RETURNING id",
      "DELETE FROM deploy_rolls RETURNING id",
      "UPDATE deploy_roll_trees SET files = '[]'::jsonb RETURNING digest",
      "DELETE FROM deploy_roll_trees RETURNING digest",
    ]) {
      const tx = await db.begin();
      try {
        await tx.queryRow`SELECT set_config('app.deploy_ledger', 'write', true) AS mode`;
        let failure = "";
        const touched = await tx.rawQueryAll(statement).catch((e: unknown) => {
          failure = String(e);
          return [];
        });
        expect(touched).toEqual([]);
        expect(failure === "" || /append-only|permission denied/.test(failure)).toBe(true);
      } finally {
        await tx.rollback();
      }
    }
    // Since migration 5 the retires reference the ledger, so a plain TRUNCATE of it is refused by Postgres before the
    // trigger runs (r5 fix: r4 still expected the trigger's message); CASCADE reaches the triggers and is refused too.
    const truncates: [string, RegExp][] = [
      ["TRUNCATE deploy_rolls", /append-only|foreign key constraint|permission denied/],
      ["TRUNCATE deploy_rolls CASCADE", /append-only|permission denied/],
      ["TRUNCATE deploy_roll_trees", /append-only|permission denied/],
    ];
    for (const [statement, refusal] of truncates) {
      const tx = await db.begin();
      try {
        await tx.queryRow`SELECT set_config('app.deploy_ledger', 'write', true) AS mode`;
        await expect(tx.rawExec(statement)).rejects.toThrow(refusal);
      } finally {
        await tx.rollback();
      }
    }
  });

  it("RLS ENABLE + FORCE: outside the store's transaction no row is visible and none can be written", async () => {
    await appendRoll(roll(randomUUID()));
    const seen = await db.queryRow<{ n: string }>`SELECT count(*)::text AS n FROM deploy_rolls`;
    expect(seen?.n).toBe("0");
    await expect(
      db.exec`INSERT INTO deploy_roll_trees (digest, files) VALUES (${H("f")}, '[]'::jsonb)`,
    ).rejects.toThrow(/row-level security|policy/);
    const s = await rlsState(await getOrm());
    for (const t of ["deploy_rolls", "deploy_roll_trees"])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        // RLS_STATE_SQL's has_policy means a policy on app.tenant_id (the tenant-table template). A platform table
        // has none, by design: a tenant policy would be OR-ed with the ledger's and open it (deploy-ledger-rls.test.ts).
        has_policy: false,
        has_tenant_id: false,
      });
    expect(await ledgerPolicies(["deploy_rolls", "deploy_roll_trees"])).toEqual(
      expectedPolicies(["deploy_rolls", "deploy_roll_trees"]),
    );
  });
});

/*
 * The retire list (ACA-2851 r4, writes and append-only r5) against the real config database (encore test; written, not
 * run on box 1). The ledger tables hold no tenant: their "tenants" are the environments a record or retire names, and
 * their "roles" are the store's `app.deploy_ledger` modes. As designed (migrations 4 and 5):
 *   - a retire is inserted only under 'retire', a record or a tree only under 'write'; no mode, an empty one or a
 *     look-alike inserts nothing anywhere;
 *   - the table binds a retire to the record's own id, environment and digest even for a statement written straight
 *     into it (never a record of another environment, never another digest), once per record, two different people
 *     with two different keys and two different key materials;
 *   - append-only: UPDATE and DELETE change no row of any ledger table under any mode; TRUNCATE is refused under every
 *     mode, plain or CASCADE; and the append-only triggers stand for the table OWNER too: they are enabled for every
 *     role on all three tables, the service role can neither lift row security nor skip triggers, and when the
 *     connection does own the tables (not under `encore test`, which connects as a non-owner service role) lifting row
 *     security (NO FORCE or DISABLE) still leaves every change, removal and truncate refused by the triggers. DDL that
 *     drops a trigger is a migration: reviewed, and refused by the migration-order gate once applied (runbook 8a);
 *   - RLS ENABLE + FORCE: rows are visible only under the modes the policies name.
 * Every statement runs in its own transaction that is rolled back, so nothing a test tries is ever kept. The signature
 * and token rules are unit-tested in deploy-retire.test.ts.
 */
describe("deploy roll retires (real database)", () => {
  const SHA = "0123456789abcdef0123456789abcdef01234567";
  const H = (c: string) => c.repeat(64);
  const FP_A = `SHA256:${"A".repeat(43)}`;
  const FP_B = `SHA256:${"B".repeat(43)}`;
  const MAT_A = `SHA256:${"C".repeat(43)}`;
  const MAT_B = `SHA256:${"D".repeat(43)}`;
  /** Every mode a transaction can be in: none, empty, the three real ones, and look-alikes. */
  const MODES: (string | null)[] = [
    null,
    "",
    "read",
    "write",
    "retire",
    "RETIRE",
    "retire ",
    "write,retire",
    "admin",
  ];

  type Tx = Awaited<ReturnType<typeof db.begin>>;

  const recordIn = async (env: string) => {
    const r = buildRoll(
      {
        env,
        sha: SHA,
        writer: "ci",
        databases: [
          {
            name: "config",
            files: [{ file: "1_config.up.sql", sha256: randomBytes(32).toString("hex") }],
          },
        ],
      },
      { env, revision: SHA, deployId: randomUUID() },
      [{ name: "config", state: "read", versions: [5], highest: 5, dirty: false }],
    );
    return appendRoll(r);
  };
  const recordOne = () => recordIn("test");
  const retire = (record: number, digest: string, over: Partial<NewRetire> = {}): NewRetire => ({
    env: "test",
    record,
    recordDigest: digest,
    reason: "a record written by a faulty writer",
    issued: "2026-11-30T11:00:00Z",
    proposer: "ana",
    approver: "ben",
    proposerKey: FP_A,
    approverKey: FP_B,
    proposerKeyMaterial: MAT_A,
    approverKeyMaterial: MAT_B,
    proposerSignature: "-----BEGIN SSH SIGNATURE-----\nproposer\n-----END SSH SIGNATURE-----",
    approverSignature: "-----BEGIN SSH SIGNATURE-----\napprover\n-----END SSH SIGNATURE-----",
    ...over,
  });

  /** Runs `fn` in its own transaction with `app.deploy_ledger` set to `mode` (left unset for null); always rolled back. */
  async function inMode<T>(mode: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const tx = await db.begin();
    try {
      if (mode !== null)
        await tx.queryRow`SELECT set_config('app.deploy_ledger', ${mode}, true) AS mode`;
      return await fn(tx);
    } finally {
      await tx.rollback();
    }
  }

  /** An outcome in one word: "ok" (no error), "rls" (refused by row-level security), else the error itself. */
  const kind = (out: { error: string }) =>
    out.error === "" ? "ok" : /row-level security/.test(out.error) ? "rls" : out.error;

  /** One statement's outcome: the rows it returned, or the error (which aborts the transaction). */
  async function attempt(
    tx: Tx,
    sql: string,
    ...params: (string | number)[]
  ): Promise<{ rows: number; error: string }> {
    try {
      const rows = await tx.rawQueryAll(sql, ...params);
      return { rows: rows.length, error: "" };
    } catch (e: unknown) {
      return { rows: 0, error: String(e) };
    }
  }

  const INSERT_RETIRE = `
    INSERT INTO deploy_roll_retires (record_id, env, record_digest, reason, issued_at, proposer, approver,
                                     proposer_key, approver_key, proposer_key_material, approver_key_material,
                                     proposer_signature, approver_signature)
    VALUES ($1, $2, $3, 'written straight into the table', now(), 'ana', 'ben', $4, $5, $6, $7, 's', 't')
    RETURNING id`;
  const insertRetire = (tx: Tx, record: number, env: string, digest: string) =>
    attempt(tx, INSERT_RETIRE, record, env, digest, FP_A, FP_B, MAT_A, MAT_B);

  /** The three ledger tables, each with its key column and a change to try. */
  const TABLES = [
    { name: "deploy_roll_retires", key: "id", change: "reason = 'changed afterwards!'" },
    { name: "deploy_rolls", key: "id", change: "writer = 'box'" },
    { name: "deploy_roll_trees", key: "digest", change: "files = '[]'::jsonb" },
  ];

  /** One retired record: its retire id, its record id and its tree digest (the key of one row of each table). */
  const retiredFixture = async () => {
    const rec = await recordOne();
    const first = await appendRetire(retire(rec.id, rec.digest));
    if (first.kind !== "inserted") throw new Error("the fixture retire must be inserted");
    const tree = await inMode(
      "read",
      (tx) =>
        tx.queryRow<{ tree: string }>`
        SELECT databases -> 0 ->> 'tree' AS tree FROM deploy_rolls WHERE id = ${rec.id}`,
    );
    if (!tree) throw new Error("the fixture record must be readable");
    const keys: Record<string, string | number> = {
      deploy_roll_retires: first.id,
      deploy_rolls: rec.id,
      deploy_roll_trees: tree.tree,
    };
    return keys;
  };

  /** The row's whole text, read under 'read' inside `tx` ('' when there is none). */
  const rowText = async (tx: Tx, table: string, key: string, value: string | number) => {
    await tx.queryRow`SELECT set_config('app.deploy_ledger', 'read', true) AS mode`;
    const row = await tx.rawQueryRow<{ t: string }>(
      `SELECT t::text AS t FROM ${table} t WHERE ${key} = $1`,
      value,
    );
    return row?.t ?? "";
  };

  it("binds a retire to a record of this environment with its digest, once; the read serves it as retired", async () => {
    const rec = await recordOne();
    expect(await appendRetire(retire(rec.id, H("0")))).toEqual({ kind: "no_record" });
    expect(await appendRetire(retire(rec.id, rec.digest, { env: "other" }))).toEqual({
      kind: "no_record",
    });
    const first = await appendRetire(retire(rec.id, rec.digest));
    expect(first.kind).toBe("inserted");
    const again = await appendRetire(
      retire(rec.id, rec.digest, { reason: "a second retire of the same record" }),
    );
    expect(again.kind).toBe("duplicate");
    const page = await readRollPage(rec.id - 1, 10);
    expect(page.records.some((r) => r.id === rec.id)).toBe(false);
    expect(page.retired.find((r) => r.id === rec.id)).toMatchObject({
      reason: "a record written by a faulty writer",
      proposer: "ana",
      approver: "ben",
    });
    expect(page.lastId).toBeGreaterThanOrEqual(rec.id);
  });

  it("the table refuses one person, one key fingerprint or one key material as both proposer and approver", async () => {
    const rec = await recordOne();
    for (const over of [
      { approver: "ana" },
      { approverKey: FP_A },
      // r5: two fingerprints (one key as ssh-ed25519, the same key as sk-ssh-ed25519) but ONE key material.
      { approverKeyMaterial: MAT_A },
    ])
      await expect(appendRetire(retire(rec.id, rec.digest, over))).rejects.toThrow(
        /deploy_roll_retires_two_people|check constraint/,
      );
    // Nothing of the refused retires was kept: the record can still be retired, once.
    expect((await appendRetire(retire(rec.id, rec.digest))).kind).toBe("inserted");
  });

  it("r7: A and -A store one canonical key material, so the table refuses them as proposer and approver", async () => {
    // A throw-away key A and its negation -A (the same bytes, sign bit flipped): two fingerprints, one material.
    const jwk = generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" });
    const a = Buffer.from(jwk.x ?? "", "base64url");
    const negA = Buffer.from(a);
    negA.writeUInt8(negA.readUInt8(31) ^ 0x80, 31);
    expect(keyMaterialOf(negA)).toBe(keyMaterialOf(a));
    expect(fingerprintOf(negA)).not.toBe(fingerprintOf(a));
    const rec = await recordOne();
    const twin = {
      proposerKey: fingerprintOf(a),
      approverKey: fingerprintOf(negA),
      proposerKeyMaterial: keyMaterialOf(a),
      approverKeyMaterial: keyMaterialOf(negA),
    };
    await expect(appendRetire(retire(rec.id, rec.digest, twin))).rejects.toThrow(
      /deploy_roll_retires_two_people|check constraint/,
    );
    // Straight into the table under 'retire' too: the CHECK, not only the endpoint, refuses it.
    const direct = await inMode("retire", (tx) =>
      attempt(
        tx,
        INSERT_RETIRE,
        rec.id,
        "test",
        rec.digest,
        twin.proposerKey,
        twin.approverKey,
        twin.proposerKeyMaterial,
        twin.approverKeyMaterial,
      ),
    );
    expect(direct.rows).toBe(0);
    expect(direct.error).toMatch(/deploy_roll_retires_two_people|check constraint/);
    // Two honest keys (different canonical materials) still retire it, once.
    expect((await appendRetire(retire(rec.id, rec.digest))).kind).toBe("inserted");
  });

  it("insert: a retire goes in only under 'retire'; no mode, an empty one or a look-alike inserts one", async () => {
    for (const mode of MODES) {
      const rec = await recordOne();
      const out = await inMode(mode, (tx) => insertRetire(tx, rec.id, "test", rec.digest));
      expect([mode, out.rows, kind(out)]).toEqual(
        mode === "retire" ? [mode, 1, "ok"] : [mode, 0, "rls"],
      );
    }
  });

  it("insert: a record or a tree goes in only under 'write'; 'retire' and every other mode insert neither", async () => {
    for (const mode of MODES) {
      const roll = await inMode(mode, (tx) =>
        attempt(
          tx,
          `INSERT INTO deploy_rolls (env, sha, deploy_id, writer, digest, databases)
           VALUES ('test', $1, $2, 'hand', $3, '[]'::jsonb) RETURNING id`,
          SHA,
          randomUUID(),
          randomBytes(32).toString("hex"),
        ),
      );
      const tree = await inMode(mode, (tx) =>
        attempt(
          tx,
          `INSERT INTO deploy_roll_trees (digest, files) VALUES ($1, '[]'::jsonb) RETURNING digest`,
          randomBytes(32).toString("hex"),
        ),
      );
      for (const out of [roll, tree])
        expect([mode, out.rows, kind(out)]).toEqual(
          mode === "write" ? [mode, 1, "ok"] : [mode, 0, "rls"],
        );
    }
  });

  it("insert across environments: even straight into the table, a retire names only a record's own env and digest", async () => {
    const mine = await recordIn("test");
    const theirs = await recordIn("other");
    const crossing: [number, string, string][] = [
      [mine.id, "other", mine.digest], // a record of 'test' retired as if it were 'other'
      [theirs.id, "test", theirs.digest], // a record of 'other' retired as if it were 'test'
      [mine.id, "test", H("0")], // another digest
      [mine.id, "test", theirs.digest], // another record's digest
      [mine.id + 1_000_000, "test", mine.digest], // no such record
    ];
    for (const [record, env, digest] of crossing) {
      const out = await inMode("retire", (tx) => insertRetire(tx, record, env, digest));
      expect(out.rows).toBe(0);
      expect(out.error).toMatch(/deploy_roll_retires_record|foreign key/);
    }
    // The record's own environment and digest: admitted (and rolled back).
    expect(
      await inMode("retire", (tx) => insertRetire(tx, theirs.id, "other", theirs.digest)),
    ).toEqual({ rows: 1, error: "" });
  });

  it("update and delete: under every mode, none or a look-alike, no row of any ledger table changes", async () => {
    const keys = await retiredFixture();
    for (const t of TABLES) {
      const value = keys[t.name] ?? "";
      const before = await inMode("read", (tx) => rowText(tx, t.name, t.key, value));
      expect(before).not.toBe("");
      for (const mode of MODES)
        for (const statement of [
          `UPDATE ${t.name} SET ${t.change} WHERE ${t.key} = $1 RETURNING ${t.key}`,
          `UPDATE ${t.name} SET ${t.change} RETURNING ${t.key}`,
          `DELETE FROM ${t.name} WHERE ${t.key} = $1 RETURNING ${t.key}`,
          `DELETE FROM ${t.name} RETURNING ${t.key}`,
        ])
          await inMode(mode, async (tx) => {
            const out = statement.includes("$1")
              ? await attempt(tx, statement, value)
              : await attempt(tx, statement);
            expect(out.rows).toBe(0);
            expect(out.error === "" || /append-only|permission denied/.test(out.error)).toBe(true);
            // Not refused: then it reached no row, and the row reads exactly as before inside the same transaction
            // (refused: the transaction is aborted and rolled back, so nothing changed either).
            const after = out.error === "" ? await rowText(tx, t.name, t.key, value) : before;
            expect(after).toBe(before);
          });
    }
  });

  it("truncate: refused under every mode and none, plain or CASCADE, on every ledger table", async () => {
    await retiredFixture();
    for (const mode of MODES) {
      for (const statement of [
        "TRUNCATE deploy_roll_retires",
        "TRUNCATE deploy_roll_trees",
        "TRUNCATE deploy_rolls CASCADE",
        "TRUNCATE deploy_roll_retires, deploy_rolls, deploy_roll_trees",
      ])
        await inMode(mode, async (tx) => {
          // The trigger's refusal (a role without the TRUNCATE privilege is refused before it: a refusal too).
          await expect(tx.rawExec(statement)).rejects.toThrow(/append-only|permission denied/);
        });
      // Plain TRUNCATE of the ledger: the retires reference it, so Postgres refuses before the trigger even runs.
      await inMode(mode, async (tx) => {
        await expect(tx.rawExec("TRUNCATE deploy_rolls")).rejects.toThrow(
          /append-only|foreign key constraint|permission denied/,
        );
      });
    }
  });

  it("the owner too: the append-only triggers are enabled for every role on every ledger table", async () => {
    // A trigger fires for every role, the table owner included; only a superuser (session_replication_role) or DDL
    // (a migration) can skip one. Each ledger table carries an enabled BEFORE UPDATE, DELETE and TRUNCATE trigger that
    // runs deploy_ledger_append_only(), and that function only raises.
    const triggers = await db.rawQueryAll<{
      tbl: string;
      enabled: string;
      fn: string;
      before: boolean;
      on_update: boolean;
      on_delete: boolean;
      on_truncate: boolean;
    }>(`
      SELECT c.relname AS tbl, t.tgenabled::text AS enabled, p.proname AS fn,
             (t.tgtype & 2) <> 0 AS before, (t.tgtype & 16) <> 0 AS on_update,
             (t.tgtype & 8) <> 0 AS on_delete, (t.tgtype & 32) <> 0 AS on_truncate
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_proc p ON p.oid = t.tgfoid
       WHERE NOT t.tgisinternal
         AND c.relname IN ('deploy_roll_retires', 'deploy_rolls', 'deploy_roll_trees')`);
    for (const t of TABLES) {
      const guards = triggers.filter(
        (g) =>
          g.tbl === t.name &&
          g.fn === "deploy_ledger_append_only" &&
          g.before &&
          (g.enabled === "O" || g.enabled === "A"),
      );
      expect([t.name, guards.some((g) => g.on_update)]).toEqual([t.name, true]);
      expect([t.name, guards.some((g) => g.on_delete)]).toEqual([t.name, true]);
      expect([t.name, guards.some((g) => g.on_truncate)]).toEqual([t.name, true]);
    }
    const fn = await db.queryRow<{ src: string }>`
      SELECT prosrc AS src FROM pg_proc WHERE proname = 'deploy_ledger_append_only'`;
    expect(fn?.src.replace(/\s+/g, " ").trim()).toBe(
      "BEGIN RAISE EXCEPTION 'the deploy roll ledger is append-only'; END",
    );
  });

  it("the owner too: this role cannot skip the triggers, and lifting row security leaves every change refused", async () => {
    const keys = await retiredFixture();
    // The service's role is no superuser and cannot bypass row security, so it cannot skip a trigger either.
    const role = await db.queryRow<{ superuser: boolean; bypassrls: boolean }>`
      SELECT rolsuper AS superuser, rolbypassrls AS bypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(role).toEqual({ superuser: false, bypassrls: false });
    const skip = await inMode(null, (tx) =>
      attempt(tx, "SET LOCAL session_replication_role = replica"),
    );
    expect(skip.error).toMatch(/permission denied/);
    // Lifting row security (FORCE off, or row security off) and trying each change: under `encore test` the role does
    // not own the tables, so the lift itself is refused and row security stays; on a connection that owns them, the lift
    // succeeds (inside a transaction that is rolled back) and the append-only trigger refuses every statement.
    const verdicts = new Set<string>();
    for (const lift of ["NO FORCE ROW LEVEL SECURITY", "DISABLE ROW LEVEL SECURITY"])
      for (const t of TABLES) {
        const value = keys[t.name] ?? "";
        for (const statement of [
          `UPDATE ${t.name} SET ${t.change} WHERE ${t.key} = $1 RETURNING ${t.key}`,
          `DELETE FROM ${t.name} WHERE ${t.key} = $1 RETURNING ${t.key}`,
          `TRUNCATE ${t.name} CASCADE`,
        ])
          verdicts.add(
            await inMode(null, async (tx) => {
              for (const other of TABLES) {
                const lifted = await attempt(tx, `ALTER TABLE ${other.name} ${lift}`);
                if (lifted.error !== "")
                  return /must be owner|42501/.test(lifted.error)
                    ? "not the owner: row security stays"
                    : `lift failed: ${lifted.error}`;
              }
              const out = statement.includes("$1")
                ? await attempt(tx, statement, value)
                : await attempt(tx, statement);
              return /append-only/.test(out.error)
                ? "owner: refused by the trigger"
                : `owner: NOT refused (${out.rows} rows) ${out.error}`;
            }),
          );
      }
    // One verdict for all 18 tries, and it is one of the two safe ones.
    expect(verdicts.size).toBe(1);
    expect(["not the owner: row security stays", "owner: refused by the trigger"]).toContain(
      [...verdicts][0],
    );
    // Rolled back either way: row security is still enabled and forced on every ledger table.
    const s = await rlsState(await getOrm());
    for (const t of TABLES) expect(s.get(t.name)).toMatchObject({ enabled: true, forced: true });
  });

  it("reads: a row is visible only under the modes the policies name, never without one or under a look-alike", async () => {
    const keys = await retiredFixture();
    const visibleUnder: Record<string, string[]> = {
      deploy_roll_retires: ["read", "write", "retire"],
      deploy_rolls: ["read", "write", "retire"],
      deploy_roll_trees: ["read", "write"],
    };
    for (const t of TABLES)
      for (const mode of MODES) {
        const value = keys[t.name] ?? "";
        const out = await inMode(mode, (tx) =>
          attempt(tx, `SELECT ${t.key} FROM ${t.name} WHERE ${t.key} = $1`, value),
        );
        expect(out).toEqual({
          rows: mode !== null && (visibleUnder[t.name] ?? []).includes(mode) ? 1 : 0,
          error: "",
        });
      }
  });

  it("RLS ENABLE + FORCE: outside the store's transaction no retire is visible and none can be written", async () => {
    const retired = await recordOne();
    await appendRetire(retire(retired.id, retired.digest));
    const seen = await db.queryRow<{
      n: string;
    }>`SELECT count(*)::text AS n FROM deploy_roll_retires`;
    expect(seen?.n).toBe("0");
    const fresh = await recordOne();
    await expect(
      db.rawExec(INSERT_RETIRE, fresh.id, "test", fresh.digest, FP_A, FP_B, MAT_A, MAT_B),
    ).rejects.toThrow(/row-level security|policy/);
    const s = await rlsState(await getOrm());
    for (const t of TABLES)
      expect(s.get(t.name)).toMatchObject({
        enabled: true,
        forced: true,
        // No tenant policy on a platform table (see the ledger test above and deploy-ledger-rls.test.ts).
        has_policy: false,
        has_tenant_id: false,
      });
    const names = TABLES.map((x) => x.name);
    expect(await ledgerPolicies(names)).toEqual(expectedPolicies(names));
  });
});
