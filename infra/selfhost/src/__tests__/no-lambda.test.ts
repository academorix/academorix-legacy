// Academorix file contract:
// Purpose: the KS account blocks Lambda account-wide (3 Dec 2026: ListFunctions AccessDenied even for admin, every region; the Milan Data stack rolled back on the VPC restrict-default-SG custom resource), so no production-selfhost stack may create a Lambda or any custom resource (logRetention, autoDeleteObjects, BucketDeployment and restrictDefaultSecurityGroup all create one), and no resource may attach the VPC's default security group; checked in every region, with and without the assistant's mail ingress.
// Boundary: synth only, dummy account 000000000000, no AWS call. The move-back EU teardown synths (`-c euTeardown=true -c moveBack=true`, src/teardown.ts) are covered too, with and without the mail ingress: no custom resource even there (the runbook empties the buckets by name), while ECR keeps EmptyOnDelete, a plain CloudFormation property.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import { stackIds } from "../config.ts";

const ROOT = new URL("../../", import.meta.url);

type Resource = { Type: string; Properties?: unknown; DeletionPolicy?: string };

/** Every template of one synth (stack name → resources). */
function templates(extra: Record<string, unknown>) {
  const cdkJson = JSON.parse(readFileSync(new URL("cdk.json", ROOT), "utf8")) as {
    context: Record<string, unknown>;
  };
  const app = new App({
    context: { ...cdkJson.context, account: "000000000000", region: "me-central-1", ...extra },
    outdir: mkdtempSync(join(tmpdir(), "selfhost-nolambda-")),
  });
  buildSelfhostApp(app, (k) => app.node.tryGetContext(k) as unknown);
  return app.synth().stacks.map((s) => ({
    name: s.stackName,
    resources: (s.template as { Resources?: Record<string, Resource> }).Resources ?? {},
  }));
}

/** A test inbound address (never a real mailbox). */
const MAIL = "ai@mail.academorix.test";

/** The move-back teardown of the EU stacks (RUNBOOK-PROD.md §1b step 3). */
const TEARDOWN = { interimEu: true, euTeardown: true, moveBack: true };
const TEARDOWN_SYNTHS: [string, Record<string, unknown>][] = [
  ["eu-south-1 teardown", { region: "eu-south-1", ...TEARDOWN }],
  ["eu-west-3 teardown", { region: "eu-west-3", ...TEARDOWN }],
  [
    "eu-south-1 teardown, betterStackLogs",
    { region: "eu-south-1", ...TEARDOWN, betterStackLogs: true },
  ],
  // The mail bucket must go with the teardown too (RUNBOOK-PROD.md §1b empties it by name).
  [
    "eu-south-1 teardown + mail ingress",
    { region: "eu-south-1", ...TEARDOWN, mailInboundAddress: MAIL },
  ],
  [
    "eu-west-3 teardown + mail ingress",
    { region: "eu-west-3", ...TEARDOWN, mailInboundAddress: MAIL },
  ],
];

const SYNTHS: [string, Record<string, unknown>][] = [
  ["default (me-central-1)", {}],
  ["me-south-1", { region: "me-south-1" }],
  ["eu-south-1 interim", { region: "eu-south-1", interimEu: true }],
  ["eu-west-3 interim", { region: "eu-west-3", interimEu: true }],
  // The assistant's mail ingress (off by default) adds an S3 bucket and Mail Manager: still no Lambda.
  ["default + mail ingress", { mailInboundAddress: MAIL }],
  ["me-south-1 + mail ingress", { region: "me-south-1", mailInboundAddress: MAIL }],
  [
    "eu-south-1 interim + mail ingress",
    { region: "eu-south-1", interimEu: true, mailInboundAddress: MAIL },
  ],
  [
    "eu-west-3 interim + mail ingress",
    { region: "eu-west-3", interimEu: true, mailInboundAddress: MAIL },
  ],
  ...TEARDOWN_SYNTHS,
];

describe("production-selfhost: no Lambda, no custom resource, no default SG", () => {
  // Staging self-host is docker compose (SelfhostStage is "production" only): it has no CDK stacks,
  // so every CDK stack there is lives in these production synths.
  for (const [label, ctx] of SYNTHS) {
    it(`${label}: the checks below cover every stack (Data, every Pubsub chunk, App, Monitor)`, () => {
      const names = templates(ctx).map((s) => s.name);
      for (const id of [stackIds.data, stackIds.app, stackIds.monitor])
        assert.ok(names.includes(id), `${id} is synthesised`);
      const pubsub = names.filter((n) => n.startsWith(stackIds.pubsub(1).replace(/-1$/, "-")));
      assert.ok(pubsub.length >= 1, "at least one Pubsub stack is synthesised");
      assert.equal(names.length, 3 + pubsub.length, `only the known stacks: ${names.join(", ")}`);
    });

    it(`${label}: no AWS::Lambda::* and no custom resource in any stack`, () => {
      const stacks = templates(ctx);
      assert.ok(stacks.length > 0, "the app builds stacks");
      const bad = stacks.flatMap((s) =>
        Object.entries(s.resources)
          .filter(
            ([, r]) =>
              r.Type.startsWith("AWS::Lambda::") ||
              r.Type.startsWith("Custom::") ||
              r.Type === "AWS::CloudFormation::CustomResource",
          )
          .map(([id, r]) => `${s.name}/${id} (${r.Type})`),
      );
      assert.deepEqual(bad, [], "the KS account blocks Lambda: no stack may create one");
    });

    it(`${label}: no resource attaches the VPC default security group`, () => {
      const offenders = templates(ctx).flatMap((s) =>
        Object.entries(s.resources)
          .filter(([, r]) => JSON.stringify(r.Properties ?? {}).includes("DefaultSecurityGroup"))
          .map(([id]) => `${s.name}/${id}`),
      );
      assert.deepEqual(offenders, [], "every resource must use one of our own security groups");
    });
  }

  for (const [label, ctx] of TEARDOWN_SYNTHS) {
    it(`${label}: buckets are Delete without auto-delete, ECR keeps EmptyOnDelete`, () => {
      const all = templates(ctx).flatMap((s) => Object.values(s.resources));
      const buckets = all.filter((r) => r.Type === "AWS::S3::Bucket");
      assert.ok(buckets.length >= 2, "the access-log bucket and the Encore buckets");
      for (const b of buckets) assert.equal(b.DeletionPolicy, "Delete");
      const repos = all.filter((r) => r.Type === "AWS::ECR::Repository");
      assert.equal(repos.length, 1);
      assert.equal((repos[0]!.Properties as { EmptyOnDelete?: unknown }).EmptyOnDelete, true);
    });
  }
});
