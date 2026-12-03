// Academorix file contract:
// Purpose: the EU teardown of the move back (ACA-3137, CTO go 3 Dec; RUNBOOK-PROD.md §1b step 3): `-c euTeardown=true` is accepted only with an interim EU region AND `-c moveBack=true` and refused everywhere else (every GCC region, the live interim deploy, `moveBack` alone); with both, no stack keeps termination protection, no resource keeps a Retain or Snapshot policy, RDS deletion protection is off with its automated backups deleted, the KMS keys go in the minimum window, every bucket is Delete with no auto-delete custom resource (no Lambda, not even in the teardown: the runbook empties the buckets by name before the destroy), ECR empties on delete (a plain CloudFormation property) and every role still carries the selfhost boundary. The teardown synth carries the assistant's mail ingress (`-c mailInboundAddress`), so its bucket `academorix-shp-assistant-mail-<account>` is Delete too (RETAIN outside the teardown) and the runbook empties it by name. Without the flag the GCC synths and the interim synth keep every protection, and `-c euTeardown=false -c moveBack=false` synthesises the same templates as no flag.
// Boundary: synth only, dummy account 000000000000, no AWS call. The byte-for-byte check against the previous tip's synth is the lane's self-check (cdk synth of both trees, diffed), not this file.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §1b
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import { configFromContext, mailBucketName, parseEuTeardown, stackIds } from "../config.ts";
import { EU_TEARDOWN_ANNOTATION_ID, TEARDOWN_KMS_PENDING_DAYS } from "../teardown.ts";

const ROOT = new URL("../../", import.meta.url);

type Resource = {
  Type: string;
  Properties?: Record<string, unknown>;
  DeletionPolicy?: string;
  UpdateReplacePolicy?: string;
};

/** Synthesises every stack; returns each stack's template, its termination protection and warnings. */
function synth(extra: Record<string, unknown> = {}) {
  const cdkJson = JSON.parse(readFileSync(new URL("cdk.json", ROOT), "utf8")) as {
    context: Record<string, unknown>;
  };
  const app = new App({
    context: { ...cdkJson.context, account: "000000000000", region: "me-central-1", ...extra },
    outdir: mkdtempSync(join(tmpdir(), "selfhost-teardown-")),
  });
  const warned: string[] = [];
  buildSelfhostApp(
    app,
    (k) => app.node.tryGetContext(k) as unknown,
    (m) => warned.push(m),
  );
  const stacks = app.synth().stacks.map((s) => ({
    name: s.stackName,
    text: JSON.stringify(s.template),
    resources: Object.entries(
      (s.template as { Resources?: Record<string, Resource> }).Resources ?? {},
    ),
    terminationProtection: s.terminationProtection === true,
    warnings: s.messages
      .filter((m) => m.level === "warning")
      .map((m) => ({ id: JSON.stringify(m.entry), text: String(m.entry.data) })),
  }));
  return { stacks, warned };
}

/** A context reader over a plain object (configFromContext only, no synth). */
const ctx = (o: Record<string, unknown>) => (k: string) => ({ account: "000000000000", ...o })[k];

const KEEPING = new Set(["Retain", "RetainExceptOnCreate", "Snapshot"]);
const EU = { interimEu: "true" };
/** A test inbound address (never a real mailbox): the mail ingress adds its bucket to the stacks. */
const MAIL = "ai@mail.academorix.test";

/** The assistant's mail bucket of one synth (Data stack), found by its name. */
const mailBucket = (stacks: ReturnType<typeof synth>["stacks"]) =>
  stacks
    .find((s) => s.name === stackIds.data)!
    .resources.find(
      ([, r]) =>
        r.Type === "AWS::S3::Bucket" && r.Properties?.BucketName === mailBucketName("000000000000"),
    )?.[1];

describe("EU teardown switch: accepted only for an interim EU region at the move back", () => {
  it("accepts -c euTeardown=true -c moveBack=true in eu-south-1", () => {
    for (const region of ["eu-south-1"])
      assert.equal(
        configFromContext(ctx({ region, ...EU, euTeardown: "true", moveBack: "true" })).euTeardown,
        true,
        region,
      );
  });

  it("is off by default and with euTeardown=false / moveBack=false", () => {
    assert.equal(configFromContext(ctx({ region: "me-central-1" })).euTeardown, false);
    assert.equal(configFromContext(ctx({ region: "eu-south-1", ...EU })).euTeardown, false);
    assert.equal(
      configFromContext(
        ctx({ region: "eu-south-1", ...EU, euTeardown: "false", moveBack: "false" }),
      ).euTeardown,
      false,
    );
  });

  it("refuses it in every GCC region, with or without moveBack", () => {
    for (const region of ["me-central-1"])
      for (const moveBack of [undefined, "true"])
        assert.throws(
          () => configFromContext(ctx({ region, euTeardown: "true", moveBack })),
          /euTeardown: refused in me-central-1\. The teardown switch is only for the EU stacks/,
          `${region ?? "default"} moveBack=${moveBack ?? "unset"}`,
        );
  });

  it("refuses it for the live interim deploy (an EU region without moveBack)", () => {
    for (const region of ["eu-south-1"])
      for (const moveBack of [undefined, "false"])
        assert.throws(
          () => configFromContext(ctx({ region, ...EU, euTeardown: "true", moveBack })),
          /euTeardown: refused in eu-south-1 without -c moveBack=true/,
          region,
        );
  });

  it("ACA-3982 waves r6, r7: eu-west-3 and me-south-1 never get past the region rule, teardown or not", () => {
    for (const region of ["eu-west-3", "me-south-1"])
      for (const interim of [{}, EU])
        for (const moveBack of [undefined, "true"])
          assert.throws(
            () => configFromContext(ctx({ region, ...interim, euTeardown: "true", moveBack })),
            new RegExp(`region: ${region} is refused: it needs a new owner signature`),
          );
  });

  it("refuses moveBack alone, in an EU region and in a GCC region", () => {
    for (const o of [{ region: "eu-south-1", ...EU }, { region: "me-central-1" }])
      assert.throws(
        () => configFromContext(ctx({ ...o, moveBack: "true" })),
        /moveBack: -c moveBack=true only goes with -c euTeardown=true/,
      );
  });

  it("never gets past the region rule: an EU region without interimEu is refused first", () => {
    assert.throws(
      () => configFromContext(ctx({ region: "eu-south-1", euTeardown: "true", moveBack: "true" })),
      /region: eu-south-1 is refused without -c interimEu=true/,
    );
  });

  it("parseEuTeardown answers the same rules directly", () => {
    assert.equal(parseEuTeardown(false, false, "me-central-1"), false);
    assert.equal(parseEuTeardown(true, true, "eu-south-1"), true);
    assert.throws(() => parseEuTeardown(true, true, "me-central-1"), /refused in me-central-1/);
    assert.throws(() => parseEuTeardown(true, false, "eu-south-1"), /without -c moveBack=true/);
    assert.throws(() => parseEuTeardown(false, true, "eu-south-1"), /only goes with/);
  });
});

describe("synths without the teardown keep every protection", () => {
  const cases = [
    { label: "me-central-1", extra: { region: "me-central-1" } },
    { label: "interim eu-south-1", extra: { region: "eu-south-1", ...EU } },
  ];
  for (const { label, extra } of cases) {
    const plain = synth(extra);
    it(`${label}: euTeardown=false moveBack=false gives the same templates as no flag`, () => {
      const off = synth({ ...extra, euTeardown: "false", moveBack: "false" });
      assert.deepEqual(
        off.stacks.map((s) => [s.name, s.terminationProtection, s.text]),
        plain.stacks.map((s) => [s.name, s.terminationProtection, s.text]),
      );
    });

    it(`${label}: termination protection, RDS protection + final snapshot, RETAIN keys`, () => {
      for (const s of plain.stacks)
        if (s.name === stackIds.data || s.name.startsWith("AcademorixSelfhostPubsub-"))
          assert.ok(s.terminationProtection, `${s.name} keeps termination protection`);
      const data = plain.stacks.find((s) => s.name === stackIds.data)!;
      const db = data.resources.find(([, r]) => r.Type === "AWS::RDS::DBInstance")![1];
      assert.equal(db.DeletionPolicy, "Snapshot");
      assert.equal(db.Properties?.DeletionProtection, true);
      const keys = plain.stacks.flatMap((s) =>
        s.resources.filter(([, r]) => r.Type === "AWS::KMS::Key"),
      );
      assert.ok(keys.length >= 3);
      for (const [id, k] of keys) {
        assert.equal(k.DeletionPolicy, "Retain", id);
        assert.equal(k.Properties?.PendingWindowInDays, 30, id);
      }
      for (const s of plain.stacks) {
        assert.ok(!s.text.includes("Custom::S3AutoDeleteObjects"), `${s.name} auto-deletes`);
        assert.ok(!s.text.includes("EmptyOnDelete"), `${s.name} empties ECR`);
        assert.ok(
          !s.warnings.some((w) => w.id.includes(EU_TEARDOWN_ANNOTATION_ID)),
          `${s.name} warns of a teardown`,
        );
      }
      assert.ok(!plain.warned.some((w) => w.includes("EU TEARDOWN")));
    });
  }

  it("interim eu-south-1 with the mail ingress: the mail bucket stays Retain", () => {
    const bucket = mailBucket(
      synth({ region: "eu-south-1", ...EU, mailInboundAddress: MAIL }).stacks,
    );
    assert.ok(bucket, "the mail bucket is synthesised");
    assert.equal(bucket.DeletionPolicy, "Retain");
    assert.equal(bucket.UpdateReplacePolicy, "Retain");
  });
});

describe("the EU teardown synth (-c euTeardown=true -c moveBack=true)", () => {
  for (const region of ["eu-south-1"]) {
    const { stacks, warned } = synth({
      region,
      ...EU,
      euTeardown: "true",
      moveBack: "true",
      betterStackLogs: "true",
      mailInboundAddress: MAIL,
    });
    const all = stacks.flatMap((s) => s.resources.map(([id, r]) => ({ stack: s.name, id, r })));
    const ofType = (t: string) => all.filter((x) => x.r.Type === t);

    it(`${region}: no stack keeps termination protection`, () => {
      assert.ok(stacks.length >= 4);
      for (const s of stacks) assert.equal(s.terminationProtection, false, s.name);
    });

    it(`${region}: every resource is Delete on delete and on replace (no Retain, no Snapshot)`, () => {
      for (const { stack, id, r } of all) {
        assert.ok(!KEEPING.has(r.DeletionPolicy ?? ""), `${stack}/${id} ${r.DeletionPolicy}`);
        assert.ok(!KEEPING.has(r.UpdateReplacePolicy ?? ""), `${stack}/${id} replace`);
        assert.equal(r.DeletionPolicy, "Delete", `${stack}/${id}`);
      }
      for (const s of stacks)
        for (const word of ['"Retain"', '"Snapshot"', '"RetainExceptOnCreate"'])
          assert.ok(!s.text.includes(word), `${s.name} has ${word}`);
    });

    it(`${region}: RDS deletion protection off, automated backups deleted, no final snapshot`, () => {
      const [db] = ofType("AWS::RDS::DBInstance");
      assert.ok(db);
      assert.equal(db.r.Properties?.DeletionProtection, false);
      assert.equal(db.r.Properties?.DeleteAutomatedBackups, true);
      assert.equal(db.r.DeletionPolicy, "Delete");
      assert.equal(db.r.Properties?.FinalDBSnapshotIdentifier, undefined);
      for (const c of ofType("AWS::ElastiCache::ReplicationGroup")) {
        assert.equal(c.r.DeletionPolicy, "Delete", c.id);
        assert.equal(c.r.Properties?.FinalSnapshotIdentifier, undefined, c.id);
      }
    });

    it(`${region}: KMS keys scheduled for deletion with the minimum window`, () => {
      const keys = ofType("AWS::KMS::Key");
      assert.ok(keys.length >= 3, "data, messaging and alarm keys");
      for (const k of keys)
        assert.equal(k.r.Properties?.PendingWindowInDays, TEARDOWN_KMS_PENDING_DAYS, k.id);
      assert.equal(TEARDOWN_KMS_PENDING_DAYS, 7);
    });

    it(`${region}: every bucket is Delete with no auto-delete resource, ECR empties on delete`, () => {
      const buckets = ofType("AWS::S3::Bucket");
      assert.ok(buckets.length >= 3, "access logs, Encore buckets, failed batches");
      for (const b of buckets) assert.equal(b.r.DeletionPolicy, "Delete", `${b.stack}/${b.id}`);
      // No autoDeleteObjects: CDK makes it a Lambda custom resource, and the KS account allows no
      // Lambda (no-lambda.test.ts); RUNBOOK-PROD.md §1b step 3 empties the buckets by name instead.
      const custom = all.filter(
        (x) =>
          x.r.Type.startsWith("Custom::") ||
          x.r.Type.startsWith("AWS::Lambda::") ||
          x.r.Type === "AWS::CloudFormation::CustomResource",
      );
      assert.deepEqual(
        custom.map((x) => `${x.stack}/${x.id}`),
        [],
      );
      for (const s of stacks) assert.ok(!s.text.includes("AutoDeleteObjects"), s.name);
      const repos = ofType("AWS::ECR::Repository");
      assert.equal(repos.length, 1);
      assert.equal(repos[0]!.r.Properties?.EmptyOnDelete, true);
      for (const t of ["AWS::SecretsManager::Secret", "AWS::Logs::LogGroup"])
        assert.ok(ofType(t).length > 0, t);
    });

    it(`${region}: the assistant's mail bucket is Delete too, by its name (emptied by the runbook)`, () => {
      const bucket = mailBucket(stacks);
      assert.ok(bucket, `${mailBucketName("000000000000")} is synthesised`);
      assert.equal(bucket.DeletionPolicy, "Delete");
      assert.equal(bucket.UpdateReplacePolicy, "Delete");
      assert.equal(
        ofType("AWS::SES::MailManagerRuleSet").length,
        1,
        "the mail ingress is in the synth",
      );
    });

    it(`${region}: every role carries the boundary`, () => {
      const roles = ofType("AWS::IAM::Role");
      assert.ok(roles.length > 0);
      for (const x of roles)
        assert.match(
          JSON.stringify(x.r.Properties?.PermissionsBoundary ?? ""),
          /academorix-selfhost-boundary/,
          `${x.stack}/${x.id}`,
        );
    });

    it(`${region}: every stack warns of the teardown, naming the region; stderr once`, () => {
      for (const s of stacks)
        assert.ok(
          s.warnings.some(
            (w) =>
              w.id.includes(EU_TEARDOWN_ANNOTATION_ID) &&
              w.text.includes(`EU TEARDOWN in ${region}`),
          ),
          s.name,
        );
      assert.equal(warned.filter((w) => w.includes("EU TEARDOWN")).length, 1);
    });

    it(`${region}: names no other selfhost region`, () => {
      for (const other of ["me-central-1", "me-south-1", "eu-south-1", "eu-west-3"])
        if (other !== region)
          for (const s of stacks) assert.ok(!s.text.includes(other), `${s.name} names ${other}`);
    });
  }
});
