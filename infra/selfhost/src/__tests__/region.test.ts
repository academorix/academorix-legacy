// Academorix file contract:
// Purpose: the production-selfhost region is a parameter (ACA-3137, owner FIG-88 3 Dec: production in me-south-1 while AWS reports me-central-1 impaired; GCC only): a `-c region=me-south-1` synth names me-south-1 everywhere and me-central-1 nowhere (templates and every other cloud-assembly file), a default synth stays in me-central-1 and never names me-south-1, every stack's environment follows the region, and the context overrides (instanceType, rdsInstanceType, cacheNodeType) reach the templates. The interim EU region (owner FIG-88 3 Dec: me-south-1 unreachable) is refused without -c interimEu=true; with it every stack sits in eu-west-3, carries the residency-gap warning (and the warning goes to stderr once), no file names a GCC region, a default synth never names eu-west-3, and the EC2 host stays the only instance at 4 vCPU by default.
// Boundary: synth only, dummy account 000000000000, no AWS call.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §1
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp, INTERIM_EU_ANNOTATION_ID } from "../app.ts";
import {
  GCC_REGIONS,
  INTERIM_EU_WARNING,
  INTERIM_REGIONS,
  parseRegion,
  SELFHOST_REGIONS,
  stackIds,
} from "../config.ts";

const ROOT = new URL("../../", import.meta.url);

/**
 * Synthesises every stack into a fresh folder; returns the templates (as text), every file's text,
 * each stack's warnings and what went to the interim warning channel (stderr in the CLI).
 */
function synth(extra: Record<string, unknown> = {}) {
  const cdkJson = JSON.parse(readFileSync(new URL("cdk.json", ROOT), "utf8")) as {
    context: Record<string, unknown>;
  };
  const outdir = mkdtempSync(join(tmpdir(), "selfhost-region-"));
  const app = new App({
    context: { ...cdkJson.context, account: "000000000000", ...extra },
    outdir,
  });
  const warned: string[] = [];
  buildSelfhostApp(
    app,
    (k) => app.node.tryGetContext(k) as unknown,
    (m) => warned.push(m),
  );
  const assembly = app.synth();
  const templates = assembly.stacks.map((s) => ({
    name: s.stackName,
    region: s.environment.region,
    text: JSON.stringify(s.template),
    warnings: s.messages.filter((m) => m.level === "warning").map((m) => String(m.entry.data)),
  }));
  const files: { path: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else files.push({ path: p.slice(outdir.length + 1), text: readFileSync(p, "utf8") });
    }
  };
  walk(outdir);
  return { templates, files, warned };
}

/** Every resource of the stack `id` in `templates`. */
const resourcesOf = (templates: { name: string; text: string }[], id: string) =>
  Object.values(
    (
      JSON.parse(templates.find((t) => t.name === id)?.text ?? "{}") as {
        Resources?: Record<string, { Type: string; Properties?: Record<string, unknown> }>;
      }
    ).Resources ?? {},
  );

describe("production-selfhost region", () => {
  const south = synth({ region: "me-south-1" });
  const central = synth();

  it("puts every stack of a -c region=me-south-1 synth in me-south-1", () => {
    assert.ok(south.templates.length >= 4);
    for (const t of south.templates) assert.equal(t.region, "me-south-1", t.name);
  });

  it("a me-south-1 synth names me-central-1 in no template", () => {
    for (const t of south.templates)
      assert.ok(!t.text.includes("me-central-1"), `${t.name} names me-central-1`);
    assert.ok(
      south.templates.some((t) => t.text.includes("me-south-1")),
      "the region itself appears (kms:ViaService, user data)",
    );
  });

  it("a me-south-1 synth names me-central-1 in no cloud-assembly file at all", () => {
    for (const f of south.files)
      assert.ok(!f.text.includes("me-central-1"), `${f.path} names me-central-1`);
  });

  it("a default synth stays in me-central-1 and names me-south-1 nowhere", () => {
    for (const t of central.templates) assert.equal(t.region, "me-central-1", t.name);
    for (const f of central.files)
      assert.ok(!f.text.includes("me-south-1"), `${f.path} names me-south-1`);
  });

  it("the host's user data and the data stack description follow the region", () => {
    const host = resourcesOf(south.templates, stackIds.app).find(
      (r) => r.Type === "AWS::EC2::Instance",
    );
    const userData = JSON.stringify(host?.Properties?.UserData ?? "");
    assert.ok(userData.includes("REGION=me-south-1"), "academorix-up runs in me-south-1");
    const data = JSON.parse(
      south.templates.find((t) => t.name === stackIds.data)?.text ?? "{}",
    ) as {
      Description?: string;
    };
    assert.match(data.Description ?? "", /Holds personal data: me-south-1 only\.$/);
  });

  it("knows exactly the two GCC regions", () => {
    assert.deepEqual([...GCC_REGIONS], ["me-central-1", "me-south-1"]);
  });
});

describe("production-selfhost size overrides (defaults unchanged)", () => {
  const typeOf = (templates: { name: string; text: string }[]) => {
    const all = [stackIds.data, stackIds.app].flatMap((id) => resourcesOf(templates, id));
    const prop = (type: string, key: string) =>
      all.find((r) => r.Type === type)?.Properties?.[key] as string | undefined;
    return {
      host: prop("AWS::EC2::Instance", "InstanceType"),
      db: prop("AWS::RDS::DBInstance", "DBInstanceClass"),
      cache: prop("AWS::ElastiCache::ReplicationGroup", "CacheNodeType"),
    };
  };

  it("keeps m7i.xlarge, db.t4g.large and cache.t4g.small by default", () => {
    assert.deepEqual(typeOf(synth({ region: "me-south-1" }).templates), {
      host: "m7i.xlarge",
      db: "db.t4g.large",
      cache: "cache.t4g.small",
    });
  });

  it("takes -c instanceType, -c rdsInstanceType and -c cacheNodeType", () => {
    const { templates } = synth({
      region: "me-south-1",
      instanceType: "m5.xlarge",
      rdsInstanceType: "m5.large",
      cacheNodeType: "cache.m5.large",
    });
    assert.deepEqual(typeOf(templates), {
      host: "m5.xlarge",
      db: "db.m5.large",
      cache: "cache.m5.large",
    });
  });
});

describe("production-selfhost interim EU region (eu-west-3, owner FIG-88 3 Dec)", () => {
  it("is refused without -c interimEu=true, naming the residency rule", () => {
    assert.throws(
      () => synth({ region: "eu-west-3" }),
      /eu-west-3 is refused without -c interimEu=true\. Residency rule: .*GCC only/,
    );
    assert.throws(() => parseRegion("eu-west-3"), /Residency rule/);
    assert.throws(() => synth({ region: "eu-west-3", interimEu: "false" }), /interimEu=true/);
  });

  it("refuses -c interimEu=true with a GCC region or a non-interim foreign region", () => {
    assert.throws(() => synth({ region: "me-south-1", interimEu: "true" }), /GCC region, drop/);
    assert.throws(() => synth({ interimEu: true }), /me-central-1 is a GCC region/);
    assert.throws(() => synth({ region: "eu-west-1", interimEu: "true" }), /GCC only/);
    assert.throws(() => parseRegion("eu-central-1", true), /GCC only/);
  });

  const eu = synth({ region: "eu-west-3", interimEu: "true" });

  it("puts every stack in eu-west-3", () => {
    assert.ok(eu.templates.length >= 4);
    for (const t of eu.templates) assert.equal(t.region, "eu-west-3", t.name);
  });

  it("warns on every stack (CDK annotation) and once on the warning channel (stderr)", () => {
    for (const t of eu.templates)
      assert.ok(
        t.warnings.some(
          (w) => w.includes(INTERIM_EU_WARNING) && w.includes(INTERIM_EU_ANNOTATION_ID),
        ),
        `${t.name} has no interim EU warning`,
      );
    assert.deepEqual(eu.warned, [INTERIM_EU_WARNING]);
    assert.match(INTERIM_EU_WARNING, /OUTSIDE THE GCC/);
    assert.match(INTERIM_EU_WARNING, /No real academy data \(no Oryx import\)/);
    const data = JSON.parse(eu.templates.find((t) => t.name === stackIds.data)?.text ?? "{}") as {
      Description?: string;
    };
    assert.match(data.Description ?? "", /eu-west-3 only\. INTERIM EU, OUTSIDE THE GCC/);
  });

  it("names no GCC region in any template or cloud-assembly file", () => {
    for (const f of eu.files)
      for (const r of GCC_REGIONS) assert.ok(!f.text.includes(r), `${f.path} names ${r}`);
    assert.ok(eu.templates.some((t) => t.text.includes("eu-west-3")));
  });

  it("a GCC synth never names eu-west-3 and carries no interim warning", () => {
    for (const s of [synth(), synth({ region: "me-south-1" })]) {
      assert.deepEqual(s.warned, []);
      for (const f of s.files)
        for (const r of INTERIM_REGIONS) assert.ok(!f.text.includes(r), `${f.path} names ${r}`);
      for (const t of s.templates)
        assert.ok(!t.warnings.some((w) => w.includes("INTERIM EU")), t.name);
    }
  });

  it("knows exactly three regions, the interim one last", () => {
    assert.deepEqual([...SELFHOST_REGIONS], ["me-central-1", "me-south-1", "eu-west-3"]);
    assert.deepEqual([...INTERIM_REGIONS], ["eu-west-3"]);
  });

  it("fits a 4 vCPU on-demand quota by default: the host is the only EC2 instance", () => {
    const types = eu.templates.flatMap((t) =>
      Object.values(
        (JSON.parse(t.text) as { Resources?: Record<string, { Type: string }> }).Resources ?? {},
      ).map((r) => r.Type),
    );
    assert.equal(types.filter((t) => t === "AWS::EC2::Instance").length, 1);
    for (const t of [
      "AWS::AutoScaling::AutoScalingGroup",
      "AWS::EC2::SpotFleet",
      "AWS::EC2::EC2Fleet",
      "AWS::ECS::Cluster",
      "AWS::Batch::ComputeEnvironment",
    ])
      assert.ok(!types.includes(t), t);
    assert.equal(
      types.filter((t) => t === "AWS::EC2::NatGateway").length,
      1,
      "managed NAT, not an instance",
    );
    const host = resourcesOf(eu.templates, stackIds.app).find(
      (r) => r.Type === "AWS::EC2::Instance",
    );
    assert.equal(host?.Properties?.InstanceType, "m7i.xlarge", "4 vCPU");
  });
});
