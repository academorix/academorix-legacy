// Academorix file contract:
// Purpose: the production-selfhost region is a parameter (ACA-3137, owner FIG-88 3 Dec: production in me-south-1 while AWS reports me-central-1 impaired; GCC only): a `-c region=me-south-1` synth names me-south-1 everywhere and me-central-1 nowhere (templates and every other cloud-assembly file), a `-c region=me-central-1` synth stays in me-central-1 and never names me-south-1, there is no default region (ACA-3987: a synth without `-c region`, or with an empty or blank one, is refused with one clear message, with or without -c interimEu=true; each known region synths, the interim EU ones with -c interimEu=true; the package's synth script defaults to no region), every stack's environment follows the region, and the context overrides (instanceType, rdsInstanceType, cacheNodeType) reach the templates. The interim EU region (owner FIG-88 3 Dec: me-south-1 unreachable; eu-south-1) is refused without -c interimEu=true, and eu-west-3 with or without it (ACA-3982 wave r6: it needs a new owner signature); with the flag every stack sits in that region, carries the residency-gap warning naming it (and the warning goes to stderr once), no file names any other selfhost region, a GCC synth never names an EU region, and the EC2 host stays the only instance at 4 vCPU by default. The assistant's mail ingress (-c mailInboundAddress) sits in the stack's region in all four, its ARNs and kms:ViaService name that region, and no file names another selfhost region.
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
  INTERIM_REGIONS,
  UNSIGNED_REGIONS,
  interimEuWarning,
  parseRegion,
  REGION_REQUIRED,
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
  const central = synth({ region: "me-central-1" });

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

  it("a -c region=me-central-1 synth stays in me-central-1 and names me-south-1 nowhere", () => {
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

describe("production-selfhost region is required, no default (ACA-3987)", () => {
  it("refuses a synth without -c region, naming the rule, with or without -c interimEu=true", () => {
    for (const extra of [{}, { interimEu: "true" }, { interimEu: "false" }, { azs: "a,b" }])
      assert.throws(() => synth(extra), { message: REGION_REQUIRED }, JSON.stringify(extra));
    assert.match(REGION_REQUIRED, /-c region=<region> is required, there is no default/);
  });

  it("refuses an empty or blank region the same way, at parse and at synth", () => {
    for (const v of [undefined, null, "", " ", "\t"]) {
      assert.throws(() => parseRegion(v), { message: REGION_REQUIRED }, JSON.stringify(v));
      assert.throws(() => parseRegion(v, true), { message: REGION_REQUIRED }, JSON.stringify(v));
    }
    assert.throws(() => synth({ region: "" }), { message: REGION_REQUIRED });
    assert.throws(() => synth({ region: " ", interimEu: "true" }), { message: REGION_REQUIRED });
  });

  for (const [region, extra] of [
    ["me-central-1", {}],
    ["me-south-1", {}],
    ["eu-south-1", { interimEu: "true" }],
  ] as const)
    it(`synthesises every stack in ${region} when it is named`, () => {
      const s = synth({ region, ...extra });
      assert.ok(s.templates.length >= 4);
      for (const t of s.templates) assert.equal(t.region, region, t.name);
    });

  it("the package's synth script names no default region", () => {
    const pkg = JSON.parse(readFileSync(new URL("package.json", ROOT), "utf8")) as {
      scripts: Record<string, string>;
    };
    assert.match(pkg.scripts.synth ?? "", /-c region=\$\{SELFHOST_REGION:-\} /);
    assert.doesNotMatch(pkg.scripts.synth ?? "", /SELFHOST_REGION:-[a-z]/);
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

describe("production-selfhost interim EU regions (owner FIG-88 3 Dec)", () => {
  it("refuses -c interimEu=true with a GCC region or a non-interim foreign region", () => {
    assert.throws(() => synth({ region: "me-south-1", interimEu: "true" }), /GCC region, drop/);
    assert.throws(
      () => synth({ region: "me-central-1", interimEu: true }),
      /me-central-1 is a GCC region/,
    );
    assert.throws(() => synth({ region: "eu-west-1", interimEu: "true" }), /GCC only/);
    assert.throws(() => parseRegion("eu-central-1", true), /GCC only/);
  });

  it("a GCC synth never names an interim EU region and carries no interim warning", () => {
    for (const s of [synth({ region: "me-central-1" }), synth({ region: "me-south-1" })]) {
      assert.deepEqual(s.warned, []);
      for (const f of s.files)
        for (const r of [...INTERIM_REGIONS, ...UNSIGNED_REGIONS])
          assert.ok(!f.text.includes(r), `${f.path} names ${r}`);
      for (const t of s.templates)
        assert.ok(
          !t.warnings.some(
            (w) => w.includes("Interim EU hosting") || w.includes(INTERIM_EU_ANNOTATION_ID),
          ),
          t.name,
        );
    }
  });

  it("knows exactly three regions: the two GCC ones, then the interim one (ACA-3982 wave r6)", () => {
    assert.deepEqual([...SELFHOST_REGIONS], ["me-central-1", "me-south-1", "eu-south-1"]);
    assert.deepEqual([...INTERIM_REGIONS], ["eu-south-1"]);
    assert.deepEqual([...UNSIGNED_REGIONS], ["eu-west-3"]);
    for (const r of UNSIGNED_REGIONS)
      assert.ok(!(SELFHOST_REGIONS as readonly string[]).includes(r), `${r} is no selfhost region`);
  });

  it("refuses eu-west-3 with and without -c interimEu=true (ACA-3982 wave r6: not signed)", () => {
    for (const extra of [{}, { interimEu: "true" }, { interimEu: "false" }])
      assert.throws(
        () => synth({ region: "eu-west-3", ...extra }),
        /region: eu-west-3 is refused: it needs a new owner signature before any use/,
        JSON.stringify(extra),
      );
    assert.throws(() => parseRegion("eu-west-3", true), /needs a new owner signature/);
  });
});

for (const region of ["eu-south-1"] as const) {
  describe(`production-selfhost interim EU region ${region} (owner FIG-88 3 Dec)`, () => {
    const warning = interimEuWarning(region);

    it("is refused without -c interimEu=true, naming the residency rule", () => {
      assert.throws(
        () => synth({ region }),
        new RegExp(`${region} is refused without -c interimEu=true\\. Residency rule: .*GCC only`),
      );
      assert.throws(() => parseRegion(region), /Residency rule/);
      assert.throws(() => synth({ region, interimEu: "false" }), /interimEu=true/);
    });

    const eu = synth({ region, interimEu: "true" });

    it(`puts every stack in ${region}`, () => {
      assert.ok(eu.templates.length >= 4);
      for (const t of eu.templates) assert.equal(t.region, region, t.name);
    });

    it("warns on every stack (CDK annotation) and once on the warning channel (stderr), naming the region", () => {
      for (const t of eu.templates)
        assert.ok(
          t.warnings.some((w) => w.includes(warning) && w.includes(INTERIM_EU_ANNOTATION_ID)),
          `${t.name} has no interim EU warning`,
        );
      assert.deepEqual(eu.warned, [warning]);
      // Neutral since the owner signed the interim EU package (FIG-88, 3 Dec; wave h3).
      assert.match(warning, new RegExp(`^Interim EU hosting \\(${region}\\): `));
      assert.match(
        warning,
        /personal data is served from the EU under the owner-signed interim package \(FIG-88, 3 Dec\)/,
      );
      assert.doesNotMatch(warning, /real academy data|Oryx|until the owner signs|OUTSIDE THE GCC/i);
      const data = JSON.parse(eu.templates.find((t) => t.name === stackIds.data)?.text ?? "{}") as {
        Description?: string;
      };
      assert.match(
        data.Description ?? "",
        new RegExp(
          `${region} only\\. Interim EU hosting \\(${region}\\) under the owner-signed interim package`,
        ),
      );
    });

    it("names no other selfhost region in any template or cloud-assembly file", () => {
      for (const f of eu.files)
        for (const r of [...SELFHOST_REGIONS, ...UNSIGNED_REGIONS])
          if (r !== region) assert.ok(!f.text.includes(r), `${f.path} names ${r}`);
      assert.ok(eu.templates.some((t) => t.text.includes(region)));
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
}

describe("the assistant's mail ingress follows the region (ACA-3137 m1, no fixed region)", () => {
  for (const region of SELFHOST_REGIONS) {
    const ctx = INTERIM_REGIONS.includes(region as (typeof INTERIM_REGIONS)[number])
      ? { region, interimEu: "true" }
      : { region };
    const s = synth({ ...ctx, mailInboundAddress: "ai@mail.academorix.test" });

    it(`${region}: Mail Manager and its bucket sit in ${region}, no file names another selfhost region`, () => {
      const data = s.templates.find((t) => t.name === stackIds.data);
      assert.ok(data, "the Data stack is synthesised");
      assert.equal(data.region, region);
      for (const type of [
        "AWS::SES::MailManagerIngressPoint",
        "AWS::SES::MailManagerRuleSet",
        "AWS::SES::MailManagerTrafficPolicy",
      ])
        assert.equal(
          resourcesOf(s.templates, stackIds.data).filter((r) => r.Type === type).length,
          1,
          type,
        );
      assert.ok(data.text.includes(`arn:aws:ses:${region}:`), "the rule-set ARN names the region");
      assert.ok(
        data.text.includes(`s3.${region}.amazonaws.com`),
        "kms:ViaService names the region",
      );
      for (const f of s.files)
        for (const r of [...SELFHOST_REGIONS, ...UNSIGNED_REGIONS])
          if (r !== region) assert.ok(!f.text.includes(r), `${f.path} names ${r}`);
    });
  }
});
