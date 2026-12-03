// Academorix file contract:
// Purpose: pins PostgreSQL 18 everywhere the selfhost stack touches a server or a client (ACA-3137 C2, CTO 2 Dec): the synthesised RDS instance and its parameter group family, the staging compose image (dev parity), and the psql clients (migration image, care-files guard).
// Boundary: synth only, dummy account 000000000000, no AWS call; reads committed files.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §1
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import { PSQL_IMAGE } from "../app-stack.ts";
import { POSTGRES_MAJOR } from "../data-stack.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

describe("PostgreSQL 18 (C2)", () => {
  it("is the major the code pins", () => {
    assert.equal(POSTGRES_MAJOR, "18");
  });

  it("runs RDS on PostgreSQL 18 with a postgres18 parameter group", () => {
    const cdkJson = JSON.parse(read("cdk.json")) as { context: Record<string, unknown> };
    const app = new App({
      context: { ...cdkJson.context, account: "000000000000" },
      outdir: mkdtempSync(join(tmpdir(), "selfhost-pg-")),
    });
    buildSelfhostApp(app, (k) => app.node.tryGetContext(k) as unknown);
    const resources = app
      .synth()
      .stacks.flatMap((s) =>
        Object.values(
          (s.template as { Resources?: Record<string, { Type: string; Properties?: never }> })
            .Resources ?? {},
        ),
      );
    const dbs = resources.filter((r) => r.Type === "AWS::RDS::DBInstance");
    assert.equal(dbs.length, 1);
    const db = (dbs[0]?.Properties ?? {}) as unknown as { Engine?: string; EngineVersion?: string };
    assert.equal(db.Engine, "postgres");
    assert.equal(db.EngineVersion, "18");
    const groups = resources.filter((r) => r.Type === "AWS::RDS::DBParameterGroup");
    assert.equal(groups.length, 1);
    const group = (groups[0]?.Properties ?? {}) as unknown as {
      Family?: string;
      Parameters?: Record<string, string>;
    };
    assert.equal(group.Family, "postgres18");
    // PostgreSQL 18: log_connections is a list (receipt, authentication, authorization,
    // setup_durations, all); a boolean value makes the RDS parameter group deploy fail.
    const params = group.Parameters ?? {};
    assert.ok(params.log_connections, "log_connections is set");
    assert.doesNotMatch(params.log_connections, /^(0|1|on|off|true|false|yes|no)$/i);
    for (const v of params.log_connections.split(",")) {
      assert.ok(
        ["receipt", "authentication", "authorization", "setup_durations", "all"].includes(v.trim()),
        `log_connections value ${v} is allowed on PostgreSQL 18`,
      );
    }
    assert.equal(params.log_disconnections, "1");
  });

  it("runs staging compose on a -pg18 image, mounted the 18+ way", () => {
    const compose = read("docker-compose.yml");
    assert.match(compose, /^ {4}image: pgvector\/pgvector:[0-9.]+-pg18@sha256:[0-9a-f]{64}$/m);
    assert.match(compose, /^ {6}- pgdata:\/var\/lib\/postgresql$/m);
  });

  it("uses psql 18 in the migration image and the care-files guard", () => {
    assert.match(read("Dockerfile.migrate"), /^FROM postgres:18\.[0-9]+-alpine$/m);
    assert.match(PSQL_IMAGE, /^postgres:18\.[0-9]+-alpine$/);
  });
});
