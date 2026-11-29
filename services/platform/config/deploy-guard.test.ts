import { describe, expect, it } from "vitest";

import { configuredToken, deployDatabaseReads } from "./deploy-guard";
import { readAll, serveDeployMigrations, type AuditLine } from "./deploy-migrations";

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
    for (const db of out) {
      expect(Object.keys(db).sort()).toEqual(["dirty", "highest", "name", "state", "versions"]);
      expect(db.state).toBe("read");
      expect(db.dirty).toBe(false);
      // Every database of this app has at least one migration, applied by encore test.
      expect(db.versions.length).toBeGreaterThan(0);
      for (const v of db.versions) expect(Number.isSafeInteger(v) && v >= 0).toBe(true);
      expect([...db.versions].sort((a, b) => a - b)).toEqual(db.versions);
      expect(db.highest).toBe(db.versions[db.versions.length - 1]);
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
