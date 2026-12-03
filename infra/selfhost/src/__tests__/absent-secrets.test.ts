// Academorix file contract:
// Purpose: proves production-selfhost's academorix-up builds SECRET_JSON with every DECLARED Encore secret (ACA-3137 x7, absent secret = OFF): a name SSM does not hold (SSM cannot store an empty value) goes in as "", exactly an empty Encore secret, so the app boots and that provider stays off; held values and the tunnel-token exclusion are unchanged, and the names fit academorix-up and the EC2 user-data limit.
// Boundary: no AWS: the SECRET_JSON lines of academorix-up run in bash with a stub `aws` first on PATH that answers get-parameters-by-path from throwaway values made per run.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §3
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { declaredSecretNames, hostBootstrap, secretJsonUp } from "../app-stack.ts";
import { DEFAULT_REGION, SELFHOST_REGIONS, ssmPaths, TUNNEL_TOKEN_NAME } from "../config.ts";
import { loadEncoreResources, type EncoreResources } from "../resources.ts";

const resources = loadEncoreResources();
const DECLARED = declaredSecretNames(resources);
/** Throwaway values, made per run: never a real credential. */
const run = `${process.pid}${Date.now()}`;

/** Runs academorix-up's SECRET_JSON lines against a stub SSM holding `params`; returns SECRET_JSON. */
function secretJson(params: Record<string, string>, res: EncoreResources = resources) {
  const dir = mkdtempSync(join(tmpdir(), "selfhost-sj-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(dir, "params.json"), JSON.stringify(params));
  writeFileSync(
    join(bin, "aws"),
    [
      "#!/usr/bin/env node",
      'const p = JSON.parse(require("fs").readFileSync(process.env.STUB_PARAMS, "utf8"));',
      "const a = process.argv.slice(2);",
      'const path = a[a.indexOf("--path") + 1];',
      'if (a[0] === "ssm" && a[1] === "get-parameters-by-path" && a.includes("--with-decryption")) {',
      '  const Parameters = Object.entries(p).filter(([n]) => n.startsWith(path + "/")).map(([Name, Value]) => ({ Name, Value, Type: "SecureString" }));',
      "  process.stdout.write(JSON.stringify({ Parameters }));",
      "  process.exit(0);",
      "}",
      "process.exit(254);",
    ].join("\n"),
  );
  chmodSync(join(bin, "aws"), 0o755);
  const script = [
    "set -euo pipefail",
    `REGION=${DEFAULT_REGION}`,
    `ROOT=${ssmPaths.root}`,
    ...secretJsonUp(res),
    `printf '%s' "$SJ"`,
  ].join("\n");
  const r = spawnSync("bash", ["-c", script], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      STUB_PARAMS: join(dir, "params.json"),
    },
  });
  assert.equal(r.status, 0, r.stderr);
  return { sj: JSON.parse(r.stdout) as Record<string, string>, stderr: r.stderr };
}

describe('academorix-up: absent declared secret = OFF ("" in SECRET_JSON)', () => {
  const held = {
    [`${ssmPaths.secrets}/StripeSecretKey`]: `stripe-throwaway-${run}`,
    [`${ssmPaths.secrets}/CronGatewayKey`]: `cgk-throwaway-${run}`,
    [`${ssmPaths.secrets}/${TUNNEL_TOKEN_NAME}`]: `tunnel-throwaway-${run}`,
    "/academorix/selfhost/staging/secrets/UnifonicAppSid": "never-read-other-stage",
  };

  it('gives every declared name SSM does not hold the value "" and keeps every held value', () => {
    const absent = ["UnifonicAppSid", "TelegramAssistantBotToken", "UaePassClientId"];
    for (const n of absent) assert.ok(DECLARED.includes(n), `${n} is declared`);
    const { sj, stderr } = secretJson(held);
    assert.equal(stderr, "");
    for (const n of DECLARED) assert.ok(Object.hasOwn(sj, n), `${n} is in SECRET_JSON`);
    for (const n of absent) assert.equal(sj[n], "", `${n} is "" (provider off)`);
    assert.equal(sj.StripeSecretKey, held[`${ssmPaths.secrets}/StripeSecretKey`]);
    assert.equal(sj.CronGatewayKey, held[`${ssmPaths.secrets}/CronGatewayKey`]);
    assert.ok(!Object.hasOwn(sj, TUNNEL_TOKEN_NAME), "the tunnel token stays out");
    assert.equal(Object.keys(sj).length, new Set([...DECLARED, "CronGatewayKey"]).size);
  });

  it("puts only names on the command line, never a value", () => {
    const lines = secretJsonUp(resources);
    assert.equal(lines[0], `DECLARED='${JSON.stringify(DECLARED)}'`);
    assert.ok(lines[1]?.startsWith("SJ=$(aws ssm get-parameters-by-path"));
    assert.ok(lines[1]?.includes('--argjson d "$DECLARED"'));
  });

  it("refuses a declared name that is not a plain identifier, and an empty list", () => {
    const bad = (name: string) => ({ ...resources, secrets: [{ name, services: ["x"] }] });
    assert.throws(() => declaredSecretNames(bad("A'B")), /not an identifier/);
    assert.throws(() => declaredSecretNames(bad("A B")), /not an identifier/);
    assert.throws(() => declaredSecretNames({ ...resources, secrets: [] }), /declares no secret/);
  });

  it("is part of academorix-up in every region, and the user data stays under EC2's 16 KB", () => {
    for (const region of SELFHOST_REGIONS) {
      const repo = `123456789012.dkr.ecr.${region}.amazonaws.com/x`;
      const text = hostBootstrap(resources, repo, region).join("\n");
      for (const l of secretJsonUp(resources)) assert.ok(text.includes(l), `${region}: ${l}`);
      const bytes = Buffer.byteLength(text);
      assert.ok(bytes < 16_384 - 1024, `${region}: ${bytes} bytes`);
    }
  });
});
