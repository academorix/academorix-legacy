import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * The deploy-time helpers against a fake `aws` CLI (no AWS call): Encore bucket discovery
 * (exact match, environment by name or tag, ambiguity fails, pins win, other regions are never
 * picked) and the owner-secret readiness gate.
 */

const scripts = join(import.meta.dirname, "..");

const STUB = `#!/usr/bin/env bash
d="$STUB_DIR"
arg() { local want="$1"; shift; while [ $# -gt 0 ]; do [ "$1" = "$want" ] && { echo "$2"; return; }; shift; done; }
key() { echo "$1" | tr '/' '_'; }
case "$1 $2" in
  "ssm get-parameter") f="$d/ssm$(key "$(arg --name "$@")")"; [ -f "$f" ] && cat "$f" || { echo "ParameterNotFound" >&2; exit 254; } ;;
  "s3api list-buckets") tr '\\n' '\\t' < "$d/buckets" ;;
  "s3api get-bucket-location") f="$d/loc/$(arg --bucket "$@")"; [ -f "$f" ] && cat "$f" || { echo "NoSuchBucket" >&2; exit 254; } ;;
  "s3api get-bucket-tagging") f="$d/tags/$(arg --bucket "$@")"; [ -f "$f" ] && cat "$f" || { echo "NoSuchTagSet" >&2; exit 254; } ;;
  "secretsmanager list-secret-version-ids") f="$d/sm/$(key "$(arg --secret-id "$@")")"; [ -f "$f" ] && cat "$f" || { echo "An error occurred (ResourceNotFoundException)" >&2; exit 254; } ;;
  *) echo "unexpected aws call: $*" >&2; exit 99 ;;
esac
`;

interface Fake {
  buckets?: Record<string, { region: string; tags?: string[] }>;
  ssm?: Record<string, string>;
  secrets?: Record<string, number | "error">;
}

function fakeAws(f: Fake) {
  const dir = mkdtempSync(join(tmpdir(), "infra-platform-aws-"));
  const bin = join(dir, "bin");
  for (const sub of ["bin", "loc", "tags", "sm"]) mkdirSync(join(dir, sub), { recursive: true });
  writeFileSync(join(bin, "aws"), STUB);
  chmodSync(join(bin, "aws"), 0o755);
  writeFileSync(join(dir, "buckets"), Object.keys(f.buckets ?? {}).join("\n") + "\n");
  for (const [b, v] of Object.entries(f.buckets ?? {})) {
    writeFileSync(join(dir, "loc", b), v.region === "us-east-1" ? "None" : v.region);
    if (v.tags) writeFileSync(join(dir, "tags", b), v.tags.join("\t"));
  }
  for (const [n, v] of Object.entries(f.ssm ?? {}))
    writeFileSync(join(dir, `ssm${n.replaceAll("/", "_")}`), v);
  for (const [n, v] of Object.entries(f.secrets ?? {})) {
    const p = join(dir, "sm", n.replaceAll("/", "_"));
    if (v === "error") writeFileSync(p, "");
    else writeFileSync(p, String(v));
  }
  return { STUB_DIR: dir, PATH: `${bin}:${process.env.PATH}` };
}

function run(script: string, args: string[], env: Record<string, string>) {
  const r = spawnSync("bash", [join(scripts, script), ...args], {
    env: { ...process.env, ...env, AWS_REGION: "me-central-1" },
    encoding: "utf8",
  });
  return { code: r.status, stdout: r.stdout.trim(), stderr: r.stderr };
}

describe("discover-encore-buckets.sh", { timeout: 120_000 }, () => {
  it("finds the environment's care-files bucket by name, ignoring other environments and ours", () => {
    const env = fakeAws({
      buckets: {
        "encore-staging-aws-care-files-a1": { region: "me-central-1" },
        "encore-production-aws-care-files-b2": { region: "me-central-1" },
        "academorix-care-files-copy": { region: "me-central-1" },
        "encore-staging-aws-brand-assets-c3": { region: "me-central-1" },
      },
    });
    expect(run("discover-encore-buckets.sh", ["staging"], env)).toMatchObject({
      code: 0,
      stdout: "encore-staging-aws-care-files-a1",
    });
    expect(run("discover-encore-buckets.sh", ["production"], env).stdout).toBe(
      "encore-production-aws-care-files-b2",
    );
  });

  it("matches the environment by tag when the name doesn't carry it", () => {
    const env = fakeAws({
      buckets: {
        "app-x7-care-files-1": { region: "me-central-1", tags: ["encore", "production-aws"] },
        "app-x7-care-files-2": { region: "me-central-1", tags: ["encore", "staging-aws"] },
      },
    });
    expect(run("discover-encore-buckets.sh", ["production"], env).stdout).toBe(
      "app-x7-care-files-1",
    );
  });

  it("never picks a bucket outside the UAE region (staging: a warning)", () => {
    const env = fakeAws({
      buckets: { "encore-staging-aws-care-files-eu": { region: "eu-west-1" } },
    });
    const r = run("discover-encore-buckets.sh", ["staging"], env);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("not protected until Encore provisions it");
  });

  it('production with no match fails, unless the owner pinned the names or "none"', () => {
    const r = run("discover-encore-buckets.sh", ["production"], fakeAws({ buckets: {} }));
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("must not deploy with an unscanned upload bucket");
    const none = fakeAws({ ssm: { "/academorix/infra/production/encore-upload-buckets": "none" } });
    expect(run("discover-encore-buckets.sh", ["production"], none)).toMatchObject({
      code: 0,
      stdout: "",
    });
  });

  it("fails rather than guess when several buckets match", () => {
    const env = fakeAws({
      buckets: {
        "encore-production-aws-care-files-1": { region: "me-central-1" },
        "encore-production-aws-care-files-2": { region: "me-central-1" },
      },
    });
    const r = run("discover-encore-buckets.sh", ["production"], env);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("Pin the right one");
  });

  it("an SSM pin wins, and must be a bucket in the UAE region", () => {
    const pinned = fakeAws({
      buckets: {
        "pinned-care": { region: "me-central-1" },
        "encore-production-aws-care-files-1": { region: "me-central-1" },
      },
      ssm: { "/academorix/infra/production/encore-upload-buckets": "pinned-care" },
    });
    expect(run("discover-encore-buckets.sh", ["production"], pinned).stdout).toBe("pinned-care");
    const abroad = fakeAws({
      buckets: { "pinned-care": { region: "eu-west-1" } },
      ssm: { "/academorix/infra/production/encore-upload-buckets": "pinned-care" },
    });
    expect(run("discover-encore-buckets.sh", ["production"], abroad).code).toBe(1);
  });
});

describe("secrets-ready.sh", { timeout: 120_000 }, () => {
  const a = "academorix/ops/production/cloudflare-tunnel-token";
  const b = "academorix/ops/production/smtp-password";

  it("true only when every secret has the owner's version (two or more)", () => {
    expect(
      run("secrets-ready.sh", ["me-central-1", a, b], fakeAws({ secrets: { [a]: 2, [b]: 3 } }))
        .stdout,
    ).toBe("true");
    expect(
      run("secrets-ready.sh", ["me-central-1", a, b], fakeAws({ secrets: { [a]: 2, [b]: 1 } }))
        .stdout,
    ).toBe("false");
  });

  it("a secret that doesn't exist yet (first deploy) is not ready", () => {
    expect(run("secrets-ready.sh", ["me-central-1", a], fakeAws({})).stdout).toBe("false");
  });
});

describe("sync-secrets.sh", () => {
  it("maps every owner-filled secret, in the region its stack lives in", async () => {
    const { readFileSync } = await import("node:fs");
    const { ownerFilledSecrets } = await import("../../src/config.ts");
    const text = readFileSync(join(scripts, "sync-secrets.sh"), "utf8");
    const rows = [...text.matchAll(/^([A-Z_]+)\|([a-z0-9-]+)\|([a-z0-9/-]+)$/gm)].map((m) => ({
      region: m[2],
      id: m[3],
    }));
    const expected = [
      ...ownerFilledSecrets("staging").opsApps.map((id) => ({ id, region: "me-central-1" })),
      ...ownerFilledSecrets("production").opsApps.map((id) => ({ id, region: "me-central-1" })),
      ...ownerFilledSecrets("production").status.map((id) => ({ id, region: "eu-west-1" })),
      ...ownerFilledSecrets("production").statusOptional.map((id) => ({ id, region: "eu-west-1" })),
      ...ownerFilledSecrets("production").ciCache.map((id) => ({ id, region: "me-central-1" })),
      ...ownerFilledSecrets("production").registry.map((id) => ({ id, region: "me-central-1" })),
      ...ownerFilledSecrets("production").alerts.map((id) => ({ id, region: "me-central-1" })),
    ];
    expect(rows.sort((a, b) => a.id!.localeCompare(b.id!))).toEqual(
      expected.sort((a, b) => a.id.localeCompare(b.id)),
    );
  });
});

describe("ci-context.sh", { timeout: 120_000 }, () => {
  const filled = (stage: string) => ({
    [`academorix/ops/${stage}/cloudflare-tunnel-token`]: 2,
    [`academorix/ops/${stage}/smtp-password`]: 2,
  });
  const base = {
    buckets: { "encore-production-aws-care-files-1": { region: "me-central-1" } },
    ssm: { "/academorix/infra/alert-email": "alerts@example.test" } as Record<string, string>,
  };
  const ctxOf = (out: string) => {
    const lines = out.split("\n");
    const m: Record<string, string> = {};
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const [k, ...v] = lines[i + 1]!.split("=");
      m[k!] = v.join("=");
    }
    return m;
  };

  it("never starts the ops apps before the owner has set access-ready, even with every secret filled", () => {
    const r = run("ci-context.sh", [], fakeAws({ ...base, secrets: filled("production") }));
    expect(r.code, r.stderr).toBe(0);
    const c = ctxOf(r.stdout);
    expect(c["ops.production.run"]).toBe("false");
    expect(c.alertEmail).toBe("alerts@example.test");
    expect(c["uploadBuckets.production"]).toBe("encore-production-aws-care-files-1");
  });

  it("starts them once both the secrets and the access-ready flag are there", () => {
    const env = fakeAws({
      ...base,
      ssm: { ...base.ssm, "/academorix/infra/production/access-ready": "true" },
      secrets: filled("production"),
    });
    expect(ctxOf(run("ci-context.sh", [], env).stdout)["ops.production.run"]).toBe("true");
  });

  it("the apps switch to the pull-through cache only after the credential is filled AND the owner verified a pull", () => {
    const cred = { "ecr-pullthroughcache/docker-hub": 2 };
    const none = ctxOf(run("ci-context.sh", [], fakeAws(base)).stdout);
    expect([none["registry.rule"], none["registry.ready"]]).toEqual(["false", "false"]);
    const filledInner = ctxOf(run("ci-context.sh", [], fakeAws({ ...base, secrets: cred })).stdout);
    expect([filledInner["registry.rule"], filledInner["registry.ready"]]).toEqual([
      "true",
      "false",
    ]);
    const verified = fakeAws({
      ...base,
      ssm: { ...base.ssm, "/academorix/infra/registry-verified": "true" },
      secrets: cred,
    });
    const v = ctxOf(run("ci-context.sh", [], verified).stdout);
    expect([v["registry.rule"], v["registry.ready"]]).toEqual(["true", "true"]);
    // The flag alone (no credential) switches nothing.
    const flagOnly = fakeAws({
      ...base,
      ssm: { ...base.ssm, "/academorix/infra/registry-verified": "true" },
    });
    expect(ctxOf(run("ci-context.sh", [], flagOnly).stdout)["registry.ready"]).toBe("false");
  });

  it("sends alarms to Better Stack only once the owner filled its CloudWatch endpoint", () => {
    const none = ctxOf(run("ci-context.sh", [], fakeAws(base)).stdout);
    expect(none["alerts.betterStack"]).toBe("false");
    const filledUrl = fakeAws({
      ...base,
      secrets: { "academorix/alerts/betterstack-cloudwatch-url": 2 },
    });
    expect(ctxOf(run("ci-context.sh", [], filledUrl).stdout)["alerts.betterStack"]).toBe("true");
  });

  it("passes the Better Stack log forwarding config only when the owner set it (ACA-2954)", () => {
    const none = ctxOf(run("ci-context.sh", [], fakeAws(base)).stdout);
    expect(Object.keys(none).filter((k) => k.startsWith("logs."))).toEqual([]);
    const set = fakeAws({
      ...base,
      ssm: {
        ...base.ssm,
        "/academorix/infra/production/logs-betterstack/secret": "academorix/logs/betterstack-token",
        "/academorix/infra/production/logs-betterstack/endpoint":
          "https://s1.example.test/aws-firehose",
        "/academorix/infra/production/logs-betterstack/groups": "/aws/ecs/a,/aws/ecs/b",
      },
    });
    const c = ctxOf(run("ci-context.sh", [], set).stdout);
    expect(c["logs.betterStack.production.secret"]).toBe("academorix/logs/betterstack-token");
    expect(c["logs.betterStack.production.endpoint"]).toBe("https://s1.example.test/aws-firehose");
    expect(c["logs.betterStack.production.groups"]).toBe("/aws/ecs/a,/aws/ecs/b");
    expect(Object.keys(c).filter((k) => k.startsWith("logs.betterStack.staging"))).toEqual([]);
  });

  it("passes the owner's security flags and fails without the alert email", () => {
    const env = fakeAws({
      ...base,
      ssm: { ...base.ssm, "/academorix/infra/security/guardDutyDetector": "false" },
    });
    expect(ctxOf(run("ci-context.sh", [], env).stdout)["security.guardDutyDetector"]).toBe("false");
    expect(run("ci-context.sh", [], fakeAws({ buckets: base.buckets })).code).not.toBe(0);
  });
});

describe("flag names", () => {
  it("ci-context.sh reads the SSM flags config.ts names", async () => {
    const { readFileSync } = await import("node:fs");
    const { registryVerifiedParam, accessReadyParam } = await import("../../src/config.ts");
    const text = readFileSync(join(scripts, "ci-context.sh"), "utf8");
    expect(text).toContain(registryVerifiedParam);
    expect(text).toContain(accessReadyParam("$stage" as never));
  });
});
