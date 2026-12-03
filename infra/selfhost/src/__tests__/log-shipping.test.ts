// Academorix file contract:
// Purpose: logs reach Better Stack on both stacks (ACA-3137, CTO 2 Dec: "without it we're blind in production"). Production reuses the CloudWatch -> Firehose path (no agent on the host, no host grant for the token): the filter covers every level the three JSON-logging containers write. Staging ships with Vector: only the opted-in services, the token from a tmpfs file, events stripped to line + service + stream + time.
// Boundary: synth only, dummy account 000000000000, no AWS call; reads committed files.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §7, infra/selfhost/RUNBOOK.md "Logs to Better Stack"
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import { APP_LOG_GROUP, hostBootstrap } from "../app-stack.ts";
import { FORWARDED_LEVELS } from "../monitor-stack.ts";
import { loadEncoreResources } from "../resources.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

type Resource = { Type: string; Properties?: Record<string, unknown> };

function synthResources(extra: Record<string, unknown>): Resource[] {
  const cdkJson = JSON.parse(read("cdk.json")) as { context: Record<string, unknown> };
  const app = new App({
    context: { ...cdkJson.context, account: "000000000000", region: "me-central-1", ...extra },
    outdir: mkdtempSync(join(tmpdir(), "selfhost-logs-")),
  });
  buildSelfhostApp(app, (k) => app.node.tryGetContext(k) as unknown);
  return app
    .synth()
    .stacks.flatMap((s) =>
      Object.values((s.template as { Resources?: Record<string, Resource> }).Resources ?? {}),
    );
}

/** One top-level compose service block (up to the next service or the volumes section). */
function serviceBlock(compose: string, name: string): string {
  const start = compose.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, name);
  const rest = compose.slice(start + 1);
  const end = rest.slice(1).search(/\n {2}[a-z-]+:\n|\nvolumes:/);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

describe("production: container logs to Better Stack through CloudWatch -> Firehose (reused)", () => {
  it("forwards every level the app, cloudflared and supercronic write", () => {
    assert.deepEqual([...FORWARDED_LEVELS].sort(), ["error", "fatal", "warn", "warning"]);
    const filters = synthResources({ betterStackLogs: "true" }).filter(
      (r) => r.Type === "AWS::Logs::SubscriptionFilter",
    );
    assert.equal(filters.length, 1);
    const props = filters[0]?.Properties as { LogGroupName: string; FilterPattern: string };
    assert.equal(props.LogGroupName, APP_LOG_GROUP);
    for (const l of FORWARDED_LEVELS)
      assert.ok(props.FilterPattern.includes(`($.level = "${l}")`), l);
  });

  it("is off by default (sub-processor gate) and never puts a token on the host", () => {
    assert.ok(!synthResources({}).some((r) => r.Type === "AWS::Logs::SubscriptionFilter"));
    const up = hostBootstrap(
      loadEncoreResources(),
      "123.dkr.ecr.me-central-1.amazonaws.com/x",
      "me-central-1",
    ).join("\n");
    assert.ok(!/betterstack-logs-token|logs-token|logs-endpoint/.test(up));
  });

  it("the three containers log JSON with a level into the one group", () => {
    const up = hostBootstrap(
      loadEncoreResources(),
      "123.dkr.ecr.me-central-1.amazonaws.com/x",
      "me-central-1",
    ).join("\n");
    for (const stream of ["app", "tunnel", "scheduler"])
      assert.ok(up.includes(`--log-opt awslogs-stream=${stream}`), stream);
    assert.ok(up.includes("--output json run --token-file"), "cloudflared JSON");
    assert.match(read("scheduler/Dockerfile"), /^ENTRYPOINT \[[^\]]*"-json"/m);
  });
});

describe("staging: Vector ships app, scheduler and cloudflared only", () => {
  const vector = read("vector/vector.yaml");
  const compose = read("docker-compose.yml");

  it("reads the token from the tmpfs secret file only", () => {
    assert.match(vector, /token: "SECRET\[betterstack\.token\]"/);
    assert.match(vector, /type: directory\n\s+path: \/run\/vector-secrets/);
    assert.ok(!/BETTERSTACK_LOGS_TOKEN|\$\{[A-Z_]*TOKEN/.test(vector));
    assert.match(vector, /uri: "\$\{BETTERSTACK_LOGS_ENDPOINT\}"/);
  });

  it("keeps only line, service, stream and time", () => {
    assert.match(vector, /include_labels:\n\s+- academorix\.logs=ship/);
    assert.match(vector, /\. = \{[^}]*"message": \.message[^}]*\}/);
    for (const dropped of ["container_id", "image", "host", ".label ="])
      assert.ok(!vector.includes(`"${dropped}"`));
  });

  it("labels exactly app, scheduler and cloudflared, and runs the shipper locked down", () => {
    const labelled = [
      ...compose.matchAll(
        /\n {2}([a-z-]+):\n(?: {4}.*\n)*? {4}labels:\n {6}academorix\.logs: ship\n/g,
      ),
    ].map((m) => m[1]);
    assert.deepEqual(labelled.sort(), ["app", "cloudflared", "scheduler"]);
    const block = serviceBlock(compose, "logs");
    assert.match(block, /profiles: \["logs"\]/);
    assert.match(block, /image: timberio\/vector:[0-9.]+-alpine@sha256:[0-9a-f]{64}/);
    assert.match(block, /read_only: true/);
    assert.match(
      block,
      /source: \$\{SELFHOST_RUN_DIR:-\/dev\/shm\/academorix-selfhost\}\/logs\n\s+target: \/run\/vector-secrets\n\s+read_only: true/,
    );
    assert.ok(!block.includes("ports:"));
    assert.ok(!/TOKEN/.test(block.replace(/^\s*#.*$/gm, "")), "no token variable");
  });
});
