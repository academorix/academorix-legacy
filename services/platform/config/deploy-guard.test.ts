import { randomUUID } from "node:crypto";

import { rlsState } from "@academorix/backend-kit/schema-checks";
import { describe, expect, it } from "vitest";

import { db } from "./db";
import { configuredToken, deployDatabaseReads } from "./deploy-guard";
import {
  buildRoll,
  serveRecordRoll,
  type LedgerAuditLine,
  type RollSubmission,
} from "./deploy-ledger";
import { appendRetire, appendRoll, readRollPage } from "./deploy-ledger-store";
import type { NewRetire } from "./deploy-retire";
import { readAll, serveDeployMigrations, type AuditLine } from "./deploy-migrations";
import { getOrm } from "./orm";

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
    // that bypasses RLS, and refuse TRUNCATE (which RLS does not cover) for everyone.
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
        expect(failure === "" || /append-only/.test(failure)).toBe(true);
      } finally {
        await tx.rollback();
      }
    }
    for (const statement of ["TRUNCATE deploy_rolls", "TRUNCATE deploy_roll_trees"]) {
      const tx = await db.begin();
      try {
        await tx.queryRow`SELECT set_config('app.deploy_ledger', 'write', true) AS mode`;
        await expect(tx.rawExec(statement)).rejects.toThrow(/append-only/);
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
        has_policy: true,
        has_tenant_id: false,
      });
  });
});

/*
 * The retire list (ACA-2851 r4) against the real config database (encore test; written, not run on box 1): a retire is
 * bound to an existing record of this environment with its digest, one per record, two different people (the table
 * refuses one name or one key twice even past the endpoint), append-only for everyone, RLS ENABLE + FORCE, and the read
 * serves a retired record as retired instead of as a record. The signature and token rules are unit-tested in
 * deploy-retire.test.ts.
 */
describe("deploy roll retires (real database)", () => {
  const SHA = "0123456789abcdef0123456789abcdef01234567";
  const H = (c: string) => c.repeat(64);
  const FP_A = `SHA256:${"A".repeat(43)}`;
  const FP_B = `SHA256:${"B".repeat(43)}`;
  const recordOne = async () => {
    const r = buildRoll(
      {
        env: "test",
        sha: SHA,
        writer: "ci",
        databases: [{ name: "config", files: [{ file: "1_config.up.sql", sha256: H("a") }] }],
      },
      { env: "test", revision: SHA, deployId: randomUUID() },
      [{ name: "config", state: "read", versions: [5], highest: 5, dirty: false }],
    );
    return appendRoll(r);
  };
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
    proposerSignature: "-----BEGIN SSH SIGNATURE-----\nproposer\n-----END SSH SIGNATURE-----",
    approverSignature: "-----BEGIN SSH SIGNATURE-----\napprover\n-----END SSH SIGNATURE-----",
    ...over,
  });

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

  it("the table refuses one person or one key as both proposer and approver", async () => {
    const rec = await recordOne();
    await expect(appendRetire(retire(rec.id, rec.digest, { approver: "ana" }))).rejects.toThrow(
      /deploy_roll_retires_two_people|check constraint/,
    );
    await expect(appendRetire(retire(rec.id, rec.digest, { approverKey: FP_A }))).rejects.toThrow(
      /deploy_roll_retires_two_people|check constraint/,
    );
  });

  it("is append-only for everyone, and each mode writes only its own table", async () => {
    const rec = await recordOne();
    await appendRetire(retire(rec.id, rec.digest));
    for (const statement of [
      "UPDATE deploy_roll_retires SET reason = 'changed afterwards!' RETURNING id",
      "DELETE FROM deploy_roll_retires RETURNING id",
    ]) {
      const tx = await db.begin();
      try {
        await tx.queryRow`SELECT set_config('app.deploy_ledger', 'retire', true) AS mode`;
        let failure = "";
        const touched = await tx.rawQueryAll(statement).catch((e: unknown) => {
          failure = String(e);
          return [];
        });
        expect(touched).toEqual([]);
        expect(failure === "" || /append-only/.test(failure)).toBe(true);
      } finally {
        await tx.rollback();
      }
    }
    const truncate = await db.begin();
    try {
      await truncate.queryRow`SELECT set_config('app.deploy_ledger', 'retire', true) AS mode`;
      await expect(truncate.rawExec("TRUNCATE deploy_roll_retires")).rejects.toThrow(/append-only/);
    } finally {
      await truncate.rollback();
    }
    // 'write' (the roll writer) cannot add a retire; 'retire' cannot add a record.
    const write = await db.begin();
    try {
      await write.queryRow`SELECT set_config('app.deploy_ledger', 'write', true) AS mode`;
      await expect(
        write.exec`
          INSERT INTO deploy_roll_retires (record_id, env, record_digest, reason, issued_at, proposer, approver,
                                           proposer_key, approver_key, proposer_signature, approver_signature)
          VALUES (${rec.id}, 'test', ${rec.digest}, 'written in write mode', now(), 'ana', 'ben', ${FP_A}, ${FP_B}, 's', 't')`,
      ).rejects.toThrow(/row-level security|policy/);
    } finally {
      await write.rollback();
    }
    const asRetire = await db.begin();
    try {
      await asRetire.queryRow`SELECT set_config('app.deploy_ledger', 'retire', true) AS mode`;
      await expect(
        asRetire.exec`
          INSERT INTO deploy_rolls (env, sha, deploy_id, writer, digest, databases)
          VALUES ('test', ${SHA}, ${randomUUID()}, 'hand', ${H("c")}, '[]'::jsonb)`,
      ).rejects.toThrow(/row-level security|policy/);
    } finally {
      await asRetire.rollback();
    }
  });

  it("the triggers refuse a change or a removal even for the table owner with RLS out of the way", async () => {
    const rec = await recordOne();
    await appendRetire(retire(rec.id, rec.digest));
    // The service's role owns the table. Inside a transaction that is rolled back, the owner lifts FORCE (so RLS no
    // longer hides a row from it) and tries both: the append-only trigger refuses them.
    for (const statement of [
      "UPDATE deploy_roll_retires SET reason = 'changed by the owner!' RETURNING id",
      "DELETE FROM deploy_roll_retires RETURNING id",
    ]) {
      const tx = await db.begin();
      try {
        await tx.rawExec("ALTER TABLE deploy_roll_retires NO FORCE ROW LEVEL SECURITY");
        await expect(tx.rawQueryAll(statement)).rejects.toThrow(/append-only/);
      } finally {
        await tx.rollback();
      }
    }
    const s = await rlsState(await getOrm());
    expect(s.get("deploy_roll_retires")).toMatchObject({ enabled: true, forced: true });
  });

  it("RLS ENABLE + FORCE: outside the store's transaction no retire is visible and none can be written", async () => {
    const seen = await db.queryRow<{
      n: string;
    }>`SELECT count(*)::text AS n FROM deploy_roll_retires`;
    expect(seen?.n).toBe("0");
    const s = await rlsState(await getOrm());
    expect(s.get("deploy_roll_retires")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: false,
    });
  });
});
