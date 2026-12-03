// Academorix file contract:
// Purpose: pins PostgreSQL 18 everywhere the selfhost stack touches a server or a client (ACA-3137 C2, CTO 2 Dec): the synthesised RDS instance and its parameter group family, the staging compose image (dev parity), and the psql clients (migration image, care-files guard); `-c pgMajor=` (for a region without 18, CTO 3 Dec) moves the RDS engine and the family together.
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
import { DEFAULT_POSTGRES_MAJOR, parsePgMajor } from "../config.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

/** Every resource of every stack, synthesised with the committed cdk.json context plus `extra`. */
function synthResources(extra: Record<string, unknown> = {}) {
  const cdkJson = JSON.parse(read("cdk.json")) as { context: Record<string, unknown> };
  const app = new App({
    context: { ...cdkJson.context, account: "000000000000", region: "me-central-1", ...extra },
    outdir: mkdtempSync(join(tmpdir(), "selfhost-pg-")),
  });
  buildSelfhostApp(app, (k) => app.node.tryGetContext(k) as unknown);
  return app
    .synth()
    .stacks.flatMap((s) =>
      Object.values(
        (s.template as { Resources?: Record<string, { Type: string; Properties?: never }> })
          .Resources ?? {},
      ),
    );
}

describe("PostgreSQL 18 (C2)", () => {
  it("is the major the code pins", () => {
    assert.equal(DEFAULT_POSTGRES_MAJOR, "18");
    assert.equal(parsePgMajor(undefined), "18");
  });

  it("runs RDS on PostgreSQL 18 with a postgres18 parameter group", () => {
    const resources = synthResources();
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

  it("follows -c pgMajor=17: engine and parameter group family move together", () => {
    const resources = synthResources({ pgMajor: "17", region: "eu-south-1", interimEu: "true" });
    const db = (resources.find((r) => r.Type === "AWS::RDS::DBInstance")?.Properties ??
      {}) as unknown as { EngineVersion?: string };
    assert.equal(db.EngineVersion, "17");
    const group = (resources.find((r) => r.Type === "AWS::RDS::DBParameterGroup")?.Properties ??
      {}) as unknown as { Family?: string; Parameters?: Record<string, string> };
    assert.equal(group.Family, "postgres17");
    // Before 18, log_connections is a boolean; the list form would fail the deploy.
    assert.equal(group.Parameters?.log_connections, "1");
    assert.equal(group.Parameters?.log_parameter_max_length, "0", "still no bound values in logs");
  });

  it("refuses a pgMajor that is not a major from 16 up", () => {
    for (const v of ["15", "18.1", "eighteen", "8", "100"])
      assert.throws(() => parsePgMajor(v), /pgMajor/, v);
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
