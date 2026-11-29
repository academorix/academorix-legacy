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
import { appendRoll, readRollPage } from "./deploy-ledger-store";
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
