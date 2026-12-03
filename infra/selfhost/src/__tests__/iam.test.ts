// Academorix file contract:
// Purpose: synth-time IAM assertions for production-selfhost (ACA-3137, CTO IAM rulings 2 Dec): no wildcard Allow outside the documented must-stay list, every created role and user carries academorix-selfhost-boundary, the boundary keeps its region lock and denies, and the host reads SSM only under its stage with kms:Decrypt via SSM only, and every KMS grant carries kms:ViaService (messaging key via SNS and SQS only); the host's exact parameter read list, and academorix-up reading the optional sentry-dsn by NAME (unset = Sentry off). Every synth assertion runs per region (me-central-1; the interim EU region eu-south-1 with -c interimEu=true, owner FIG-88 3 Dec; eu-west-3 and me-south-1, the unsigned-region gate infra/selfhost/unsigned-regions.txt, refused everywhere until the owner signs them, ACA-3982 waves r6, r7): ARNs, kms:ViaService and SSM paths name the stack's own region. The bootstrap documents come in two pairs (CTO, 3 Dec): the DEFAULT pair allows exactly the GCC region and names no eu-* region, the EU-interim pair allows exactly that plus eu-south-1 (never an unsigned region) and differs from the default pair only in those region lists; bootstrap.sh refuses any other region, every unsigned-region gate entry first with any flag (and every region when the gate file is missing), an EU region without --interim-eu, and --interim-eu with a GCC region, applies the default pair without the flag and the EU-interim pair only with it (checked on the exact documents a run hands to a fake aws). The EU guard (CTO, 3 Dec): a GCC run is refused while the selfhost toolkit (qualifier acashp) or any AcademorixSelfhost* stack is in eu-south-1 or eu-west-3, and when that read-only describe-stacks check cannot run (fail closed); --move-back skips only the toolkit part and is refused while an EU app stack is left; --interim-eu runs no guard. --prepare-move-back (CTO, 3 Dec): a GCC region only, allowed while EU stacks exist, runs no guard and applies the EU-interim pair (never the default pair) while bootstrapping the Gulf toolkit; refused with an EU region, --interim-eu or --move-back. Also the assistant's mail ingress (CTO ruling 2 Dec; region model 3 Dec), in every region with -c mailInboundAddress: private SSE-KMS bucket with a lifecycle, a rule set whose only action is S3, default-deny traffic policy, every resource and ARN in the stack's own region, host read + delete on the prefix only.
// Boundary: synth only, dummy account 000000000000, no AWS call; reads the committed bootstrap documents.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import {
  HOST_ENV,
  hostBootstrap,
  IMDS_HOP_LIMIT,
  VIDEO_LIST_ACTIONS,
  VIDEO_OBJECT_ACTIONS,
  SENTRY_ENVIRONMENT,
  sentryUp,
  TUNNEL_TOKEN_FILE,
  TUNNEL_UID,
  tunnelUp,
} from "../app-stack.ts";
import {
  edgeReaderUserName,
  GCC_REGIONS,
  INTERIM_REGIONS,
  isInterimRegion,
  MAIL_INGRESS,
  SELFHOST_BOUNDARY,
  SELFHOST_REGIONS,
  type SelfhostRegion,
  ssmPaths,
  ssmRoot,
  STAGE,
  TUNNEL_TOKEN_NAME,
  UNSIGNED_REGIONS,
  videoBucketName,
} from "../config.ts";
import { loadEncoreResources } from "../resources.ts";

const ACCOUNT = "000000000000";
const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

type Json = Record<string, unknown>;
interface Statement {
  Sid?: string;
  Effect: "Allow" | "Deny";
  Action?: string | string[];
  NotAction?: string | string[];
  Resource?: unknown;
  NotResource?: unknown;
  Condition?: Record<string, Record<string, unknown>>;
}
interface Principal {
  stack: string;
  id: string;
  type: string;
  props: Json;
}
interface StackTemplate {
  name: string;
  region: string | undefined;
  resources: Record<string, { Type: string; Properties?: Json }>;
}
interface Grant {
  stack: string;
  /** Logical id of the IAM resource that holds the statement. */
  holder: string;
  /** Logical ids of the roles / users the statement applies to (Ref targets). */
  principals: string[];
  statement: Statement;
}

const list = <T>(v: T | T[] | undefined): T[] =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** A CloudFormation value as a string: `Fn::Join` joined, `AWS::Partition` as `aws`, any other reference as `<ref>`. */
function flat(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(flat).join(",");
  if (isObj(v) && "Fn::Join" in v) {
    const [sep, parts] = v["Fn::Join"] as [string, unknown[]];
    return parts.map(flat).join(sep);
  }
  if (isObj(v) && v.Ref === "AWS::Partition") return "aws";
  return "<ref>";
}
const resources = (s: Statement) => list(s.Resource).map(flat);
const actions = (s: Statement) => list(s.Action);

/** Synthesises the whole app (cdk.json context, as the CLI does) and returns the IAM principals and grants. */
function synth(extra: Json = {}) {
  const cdkJson = JSON.parse(read("cdk.json")) as { context: Json };
  const app = new App({
    context: { ...cdkJson.context, account: ACCOUNT, region: "me-central-1", ...extra },
    outdir: mkdtempSync(join(tmpdir(), "selfhost-iam-")),
  });
  buildSelfhostApp(
    app,
    (k) => app.node.tryGetContext(k) as unknown,
    () => {},
  );
  const principals: Principal[] = [];
  const grants: Grant[] = [];
  const stacks: StackTemplate[] = [];
  for (const stack of app.synth().stacks) {
    const template = stack.template as {
      Resources?: Record<string, { Type: string; Properties?: Json }>;
    };
    stacks.push({
      name: stack.stackName,
      region: stack.environment.region,
      resources: template.Resources ?? {},
    });
    for (const [id, r] of Object.entries(template.Resources ?? {})) {
      if (!r.Type.startsWith("AWS::IAM::")) continue;
      const props = r.Properties ?? {};
      if (r.Type === "AWS::IAM::Role" || r.Type === "AWS::IAM::User")
        principals.push({ stack: stack.stackName, id, type: r.Type, props });
      const docs: { doc: Json; principals: string[] }[] = [];
      if (r.Type === "AWS::IAM::Role" || r.Type === "AWS::IAM::User")
        for (const p of list(props.Policies as Json[] | undefined))
          docs.push({ doc: p.PolicyDocument as Json, principals: [id] });
      if (r.Type === "AWS::IAM::Policy" || r.Type === "AWS::IAM::ManagedPolicy")
        docs.push({
          doc: props.PolicyDocument as Json,
          principals: [...list(props.Roles), ...list(props.Users)].map((x) =>
            isObj(x) && typeof x.Ref === "string" ? x.Ref : flat(x),
          ),
        });
      for (const d of docs)
        for (const statement of list(d.doc.Statement as Statement[]))
          grants.push({ stack: stack.stackName, holder: id, principals: d.principals, statement });
    }
  }
  return { principals, grants, stacks };
}

/** An ARN of this account in `region`. */
const arnIn = (region: SelfhostRegion) => (service: string, resource: string) =>
  `arn:aws:${service}:${region}:${ACCOUNT}:${resource}`;

/**
 * The documented must-stay list (RUNBOOK-PROD.md §2, "Runtime IAM"): the only Allow statements that
 * may name a `*` in a resource, by Sid, and the exact wildcard resources each may name (in the
 * stack's own region). No Allow may ever carry a `*` in an action.
 */
const mustStay = (
  region: SelfhostRegion,
): Record<string, { why: string; resources: (string | RegExp)[] }> => {
  const arn = arnIn(region);
  return {
    EcrToken: {
      why: "ecr:GetAuthorizationToken has no resource-level permission",
      resources: ["*"],
    },
    SsmAgentChannels: { why: "ssmmessages / ec2messages have no resource types", resources: ["*"] },
    ReadSecretParametersPath: {
      why: "the per-secret SecureString path GetParametersByPath reads",
      resources: [arn("ssm", `parameter${ssmRoot(STAGE)}/secrets/*`)],
    },
    Publish: {
      why: "138 exact topic ARNs exceed IAM quotas; names asserted at synth",
      resources: [arn("sns", "academorix-shp-*")],
    },
    Consume: {
      why: "337 exact queue ARNs exceed IAM quotas; names asserted at synth; DLQs denied",
      resources: [arn("sqs", "academorix-shp-*--*")],
    },
    Objects: { why: "object ARN form of the three exact buckets", resources: [/^<ref>\/\*$/] },
    VideoObjects: {
      why: "object ARN form of the one video bucket (keyless, x7)",
      resources: [`arn:aws:s3:::${videoBucketName(ACCOUNT)}/*`],
    },
    ReadObjects: { why: "object ARN form of the one public bucket", resources: [/^<ref>\/\*$/] },
    OsMetricsLogGroup: {
      why: "log-group ARN form of RDSOSMetrics",
      resources: [arn("logs", "log-group:RDSOSMetrics:*")],
    },
    OsMetricsLogStreams: {
      why: "streams are named by the DB resource id, which exists only after the instance",
      resources: [arn("logs", "log-group:RDSOSMetrics:log-stream:*")],
    },
    MailManagerWritesInbound: {
      why: "object ARN form of the mail bucket's one prefix (Mail Manager's writer role)",
      resources: [/^<ref>\/inbound\/\*$/],
    },
    ReadDeleteInboundMail: {
      why: "object ARN form of the mail bucket's one prefix (the host reads and deletes)",
      resources: [/^<ref>\/inbound\/\*$/],
    },
    FailedBatchesObjects: {
      why: "object ARN form of the one Firehose backup bucket",
      resources: [/^<ref>\/\*$/],
    },
  };
};

/**
 * KMS grants that may go without a `kms:ViaService` condition, by Sid, each with its reason
 * (IAM ruling, CTO 2 Dec). Empty: every KMS grant of every role is used through one named AWS
 * service in the stack's region. Key policies (AWS::KMS::Key) are not identity grants and are not read here.
 */
const KMS_WITHOUT_VIA_SERVICE: Record<string, string> = {};
/** A `kms:ViaService` value: one AWS service endpoint in `region`. */
const viaServiceIn = (region: SelfhostRegion) =>
  new RegExp(`^[a-z0-9-]+\\.${region}\\.amazonaws\\.com$`);

interface PolicyDoc {
  Version?: string;
  Statement: Statement[];
}
/** The two bootstrap document pairs (CTO, 3 Dec): GCC-only by default, EU-interim with the flag. */
const DOCS = {
  boundary: "bootstrap/selfhost-boundary.json",
  execPolicy: "bootstrap/cdk-execution-policy.json",
  boundaryEu: "bootstrap/selfhost-boundary-eu-interim.json",
  execPolicyEu: "bootstrap/cdk-execution-policy-eu-interim.json",
} as const;
const loadDoc = (path: string) => JSON.parse(read(path)) as PolicyDoc;
const boundary = loadDoc(DOCS.boundary);
const execPolicy = loadDoc(DOCS.execPolicy);
const boundaryEu = loadDoc(DOCS.boundaryEu);
const execPolicyEu = loadDoc(DOCS.execPolicyEu);
/** The boundary a stack in `region` runs under: the EU-interim one only in an EU region. */
const boundaryFor = (region: SelfhostRegion) => (isInterimRegion(region) ? boundaryEu : boundary);
/** Each pair with the regions it must allow: [label, boundary, execution policy, regions]. */
const PAIRS: [string, PolicyDoc, PolicyDoc, readonly SelfhostRegion[]][] = [
  ["default pair, GCC only", boundary, execPolicy, GCC_REGIONS],
  ["EU-interim pair", boundaryEu, execPolicyEu, SELFHOST_REGIONS],
];
const BOUNDARY_ARN = `arn:aws:iam::${ACCOUNT}:policy/${SELFHOST_BOUNDARY}`;
const BOUNDARY_ARN_DOC = `arn:aws:iam::ACCOUNT_ID:policy/${SELFHOST_BOUNDARY}`;
const glob = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
const matches = (patterns: string[], action: string) => patterns.some((p) => glob(p).test(action));

/**
 * Each context, in me-central-1 and in the interim EU region (`-c region=eu-south-1 -c interimEu=true`;
 * eu-west-3 and me-south-1 are refused, ACA-3982 waves r6, r7).
 */
/** The assistant's inbound address in the mail-ingress contexts (a test name, never a real mailbox). */
const MAIL_ADDRESS = "ai@mail.academorix.test";
const configs: [string, Json, SelfhostRegion][] = [
  ["-c region=me-central-1", { region: "me-central-1" }, "me-central-1"],
  [
    "-c region=me-central-1 + betterStackLogs + betterStackAlarms",
    { region: "me-central-1", betterStackLogs: "true", betterStackAlarms: "true" },
    "me-central-1",
  ],
  [
    "-c region=eu-south-1 -c interimEu=true",
    { region: "eu-south-1", interimEu: "true" },
    "eu-south-1",
  ],
  [
    "-c region=eu-south-1 -c interimEu=true + betterStackLogs + betterStackAlarms",
    { region: "eu-south-1", interimEu: "true", betterStackLogs: "true", betterStackAlarms: "true" },
    "eu-south-1",
  ],
  [
    "-c region=me-central-1 + mail ingress",
    { region: "me-central-1", mailInboundAddress: MAIL_ADDRESS },
    "me-central-1",
  ],
  [
    "-c region=eu-south-1 -c interimEu=true + mail ingress",
    { region: "eu-south-1", interimEu: "true", mailInboundAddress: MAIL_ADDRESS },
    "eu-south-1",
  ],
];

for (const [name, extra, REGION] of configs) {
  describe(`selfhost IAM at synth (${name})`, () => {
    const { principals, grants } = synth(extra);
    const allows = grants.filter((g) => g.statement.Effect === "Allow");
    const arn = arnIn(REGION);
    const MUST_STAY = mustStay(REGION);
    const VIA_SERVICE = viaServiceIn(REGION);

    it("creates roles, and every role and user carries academorix-selfhost-boundary", () => {
      assert.ok(principals.some((p) => p.type === "AWS::IAM::Role"));
      for (const p of principals)
        assert.equal(
          flat(p.props.PermissionsBoundary),
          BOUNDARY_ARN,
          `${p.stack}/${p.id} (${p.type}) lacks the selfhost boundary`,
        );
    });

    it("creates no IAM user (the boundary denies iam:CreateUser) and attaches no managed policy", () => {
      for (const p of principals) {
        assert.notEqual(p.type, "AWS::IAM::User", `${p.stack}/${p.id} is a user`);
        assert.equal(
          p.props.ManagedPolicyArns,
          undefined,
          `${p.stack}/${p.id} has a managed policy`,
        );
      }
    });

    it("has no wildcard Allow outside the documented must-stay list", () => {
      for (const g of allows) {
        const where = `${g.stack}/${g.holder} ${g.statement.Sid ?? "(no sid)"}`;
        assert.equal(g.statement.NotAction, undefined, `${where}: Allow with NotAction`);
        assert.equal(g.statement.NotResource, undefined, `${where}: Allow with NotResource`);
        for (const a of actions(g.statement)) assert.ok(!a.includes("*"), `${where}: action ${a}`);
        const wild = resources(g.statement).filter((r) => r.includes("*"));
        if (wild.length === 0) continue;
        const entry = MUST_STAY[g.statement.Sid ?? ""];
        assert.ok(entry, `${where}: wildcard resource ${wild.join(" ")} not on the must-stay list`);
        for (const r of wild)
          assert.ok(
            entry.resources.some((x) => (typeof x === "string" ? x === r : x.test(r))),
            `${where}: ${r} is not the must-stay resource (${entry.why})`,
          );
      }
    });

    it("grants nothing the boundary does not allow, and nothing it denies", () => {
      const regionBoundary = boundaryFor(REGION);
      const boundaryAllows = regionBoundary.Statement.filter((s) => s.Effect === "Allow").flatMap(
        actions,
      );
      const boundaryDenies = regionBoundary.Statement.filter(
        (s) => s.Effect === "Deny" && s.Condition === undefined && list(s.Resource).includes("*"),
      ).flatMap(actions);
      for (const g of allows)
        for (const a of actions(g.statement)) {
          assert.ok(
            matches(boundaryAllows, a),
            `${g.stack}/${g.holder}: ${a} is outside the boundary`,
          );
          assert.ok(
            !matches(boundaryDenies, a),
            `${g.stack}/${g.holder}: ${a} is denied by the boundary`,
          );
        }
    });

    it("reads SSM parameters only under its stage root, never on *", () => {
      const host = allows.filter((g) => g.principals.some((p) => p.startsWith("HostRole")));
      assert.ok(host.length > 0, "no HostRole grants found");
      const prefix = arn("ssm", `parameter${ssmRoot(STAGE)}/`);
      const ssmReads = host.filter((g) =>
        actions(g.statement).some((a) => a.startsWith("ssm:GetParameter")),
      );
      assert.ok(ssmReads.length > 0);
      for (const g of ssmReads)
        for (const r of resources(g.statement)) {
          assert.notEqual(r, "*", `${g.statement.Sid}: ssm:GetParameter* on *`);
          assert.ok(
            r.startsWith(prefix) || r === prefix.slice(0, -1),
            `${g.statement.Sid}: ${r} is outside ${prefix}`,
          );
        }
    });

    it(`decrypts SecureStrings with kms:Decrypt only, via SSM in ${REGION} only`, () => {
      const host = allows.filter((g) => g.principals.some((p) => p.startsWith("HostRole")));
      const viaSsm = host.filter((g) =>
        JSON.stringify(g.statement.Condition ?? {}).includes(`ssm.${REGION}.amazonaws.com`),
      );
      assert.equal(viaSsm.length, 1, "exactly one statement may decrypt via SSM");
      const [g] = viaSsm;
      assert.deepEqual(actions(g!.statement), ["kms:Decrypt"]);
      assert.deepEqual(g!.statement.Condition, {
        StringEquals: { "kms:ViaService": `ssm.${REGION}.amazonaws.com` },
      });
    });

    it(`conditions every KMS grant on kms:ViaService in ${REGION} (no documented exception)`, () => {
      const kms = allows.filter((g) => actions(g.statement).some((a) => a.startsWith("kms:")));
      assert.ok(kms.length > 0, "no KMS grants found");
      for (const g of kms) {
        const sid = g.statement.Sid ?? "";
        const where = `${g.stack}/${g.holder} ${sid || "(no sid)"}`;
        if (KMS_WITHOUT_VIA_SERVICE[sid]) continue;
        const via = g.statement.Condition?.StringEquals?.["kms:ViaService"];
        assert.ok(via !== undefined, `${where}: KMS grant without a StringEquals kms:ViaService`);
        for (const v of list(via as string | string[]))
          assert.match(v, VIA_SERVICE, `${where}: kms:ViaService ${v} is not a ${REGION} service`);
      }
    });

    it("reads exactly the named parameters one by one, sentry-dsn and the tunnel token included", () => {
      const host = allows.filter((g) => g.principals.some((p) => p.startsWith("HostRole")));
      const own = host.find((g) => g.statement.Sid === "ReadOwnParameters");
      assert.ok(own, "no ReadOwnParameters statement");
      const root = ssmRoot(STAGE);
      assert.deepEqual(
        resources(own.statement).sort(),
        [
          `${root}/image-tag`,
          `${root}/secrets/CloudflareTunnelToken`,
          `${root}/secrets/CronGatewayKey`,
          `${root}/betterstack-heartbeat-url`,
          `${root}/sentry-dsn`,
          `${root}/endpoints/db-host`,
        ]
          .map((n) => arn("ssm", `parameter${n}`))
          .sort(),
      );
    });

    it("uses the messaging key only via SNS (publish) and SQS (receive)", () => {
      const host = allows.filter((g) => g.principals.some((p) => p.startsWith("HostRole")));
      const messaging = host.filter((g) => g.statement.Sid?.startsWith("Messaging"));
      assert.deepEqual(
        messaging.map((g) => [g.statement.Sid, actions(g.statement), g.statement.Condition]),
        [
          [
            "MessagingPublish",
            ["kms:Decrypt", "kms:GenerateDataKey"],
            { StringEquals: { "kms:ViaService": `sns.${REGION}.amazonaws.com` } },
          ],
          [
            "MessagingConsume",
            ["kms:Decrypt"],
            { StringEquals: { "kms:ViaService": `sqs.${REGION}.amazonaws.com` } },
          ],
        ],
      );
    });
  });
}

describe("bootstrap document pairs: default GCC only, EU-interim with the flag (CTO, 3 Dec)", () => {
  it("knows the one GCC region and the one interim EU region (ACA-3982 waves r6, r7)", () => {
    assert.deepEqual([...GCC_REGIONS], ["me-central-1"]);
    assert.deepEqual([...INTERIM_REGIONS], ["eu-south-1"]);
    assert.deepEqual([...SELFHOST_REGIONS], ["me-central-1", "eu-south-1"]);
  });

  it("no bootstrap document names an unsigned region (eu-west-3, me-south-1; ACA-3982 waves r6, r7)", () => {
    assert.deepEqual([...UNSIGNED_REGIONS].sort(), ["eu-west-3", "me-south-1"]);
    for (const path of Object.values(DOCS))
      for (const r of UNSIGNED_REGIONS) assert.ok(!read(path).includes(r), `${path} names ${r}`);
  });

  it("the default pair names no eu-* region anywhere", () => {
    for (const path of [DOCS.boundary, DOCS.execPolicy])
      assert.doesNotMatch(read(path), /eu-[a-z]+-\d/, path);
  });

  it("the EU-interim pair is the default pair with the EU region added to each region list, nothing else", () => {
    const gcc = JSON.stringify([...GCC_REGIONS]);
    const all = JSON.stringify([...SELFHOST_REGIONS]);
    const secretArns = (regions: readonly string[]) =>
      JSON.stringify(
        regions.map((r) => `arn:aws:secretsmanager:${r}:ACCOUNT_ID:secret:academorix/*`),
      );
    for (const [eu, base] of [
      [boundaryEu, boundary],
      [execPolicyEu, execPolicy],
    ] as [PolicyDoc, PolicyDoc][]) {
      const back = JSON.stringify(eu)
        .split(all)
        .join(gcc)
        .split(secretArns(SELFHOST_REGIONS))
        .join(secretArns(GCC_REGIONS));
      assert.equal(back, JSON.stringify(base));
      assert.notEqual(JSON.stringify(eu), JSON.stringify(base));
    }
  });
});

for (const [label, doc, , REGIONS] of PAIRS)
  describe(`academorix-selfhost-boundary (${label})`, () => {
    const byDeny = (action: string) =>
      doc.Statement.filter((s) => s.Effect === "Deny" && matches(list(s.Action), action));

    it(`allows the services only in exactly ${REGIONS.join(", ")}`, () => {
      for (const s of doc.Statement.filter((x) => x.Effect === "Allow")) {
        if (!actions(s).some((a) => a.endsWith(":*") || list(s.Resource).includes("*"))) continue;
        if (actions(s).every((a) => a.startsWith("iam:"))) continue;
        assert.deepEqual(
          s.Condition,
          { StringEquals: { "aws:RequestedRegion": [...REGIONS] } },
          s.Sid,
        );
      }
    });

    it(`denies every region outside ${REGIONS.join(", ")}, exempting only global services`, () => {
      const lock = doc.Statement.find((s) => s.Effect === "Deny" && s.NotAction !== undefined);
      assert.ok(lock, "no region lock");
      assert.deepEqual(lock.Condition, {
        StringNotEquals: { "aws:RequestedRegion": [...REGIONS] },
      });
      for (const a of list(lock.NotAction))
        assert.ok(["iam:*", "sts:*", "cloudfront:*", "route53:*"].includes(a), `exempt ${a}`);
    });

    it("denies account, billing and organization changes, budget writes, users and keys", () => {
      for (const a of [
        "organizations:*",
        "account:*",
        "billing:*",
        "aws-portal:*",
        "ce:*",
        "budgets:ModifyBudget",
        "budgets:CreateBudgetAction",
        "budgets:UpdateBudgetAction",
        "budgets:DeleteBudgetAction",
        "budgets:ExecuteBudgetAction",
        "iam:CreateUser",
        "iam:CreateAccessKey",
        "iam:CreateLoginProfile",
        "iam:DeleteRolePermissionsBoundary",
      ]) {
        const deny = byDeny(a).filter(
          (s) => s.Condition === undefined && list(s.Resource).includes("*"),
        );
        assert.ok(deny.length > 0, `no unconditional deny of ${a}`);
      }
    });

    it("denies any change to itself", () => {
      for (const a of [
        "iam:CreatePolicyVersion",
        "iam:DeletePolicy",
        "iam:SetDefaultPolicyVersion",
        "iam:DeletePolicyVersion",
      ])
        assert.ok(
          byDeny(a).some(
            (s) => list(s.Resource).includes(BOUNDARY_ARN_DOC) && s.Condition === undefined,
          ),
          `no deny of ${a} on ${BOUNDARY_ARN_DOC}`,
        );
    });

    it("requires itself on iam:CreateRole and iam:PutRolePermissionsBoundary", () => {
      for (const a of ["iam:CreateRole", "iam:PutRolePermissionsBoundary"])
        assert.ok(
          byDeny(a).some(
            (s) =>
              JSON.stringify(s.Condition) ===
              JSON.stringify({ StringNotEquals: { "iam:PermissionsBoundary": BOUNDARY_ARN_DOC } }),
          ),
          `${a} not bound to the boundary`,
        );
    });

    it("fits a managed policy (6,144 characters without whitespace)", () => {
      assert.ok(JSON.stringify(doc).length <= 6144);
    });
  });

for (const [name, extra, REGION] of configs.filter(
  ([, x]) => !x.betterStackLogs && !x.mailInboundAddress,
))
  describe(`host role: keyless OCR and video (x7, no IAM user keys; ${name})`, () => {
    const { grants } = synth(extra);
    const host = grants.filter(
      (g) => g.statement.Effect === "Allow" && g.principals.some((p) => p.startsWith("HostRole")),
    );
    const sid = (s: string) => host.find((g) => g.statement.Sid === s)?.statement;
    const VIDEO_ARN = `arn:aws:s3:::${videoBucketName(ACCOUNT)}`;
    const ownAccount = { StringEquals: { "s3:ResourceAccount": ACCOUNT } };

    it("opens the video bucket's objects with exactly the video store's calls, in this account only", () => {
      const s = sid("VideoObjects");
      assert.ok(s, "no VideoObjects grant");
      assert.deepEqual([...actions(s)].sort(), [...VIDEO_OBJECT_ACTIONS].sort());
      assert.deepEqual(resources(s), [`${VIDEO_ARN}/*`]);
      assert.deepEqual(s.Condition, ownAccount);
    });

    it("lists only the video bucket (prefixes and in-flight uploads), in this account only", () => {
      const s = sid("VideoList");
      assert.ok(s, "no VideoList grant");
      assert.deepEqual([...actions(s)].sort(), [...VIDEO_LIST_ACTIONS].sort());
      assert.deepEqual(resources(s), [VIDEO_ARN]);
      assert.deepEqual(s.Condition, ownAccount);
    });

    it("decrypts and encrypts its objects with the data key only via S3 in the stack's region", () => {
      const s = sid("ObjectsKey");
      const eq = s?.Condition?.StringEquals ?? {};
      assert.equal(eq["kms:ViaService"], `s3.${REGION}.amazonaws.com`);
      const context = list(eq["kms:EncryptionContext:aws:s3:arn"] as string[]).map(flat);
      assert.ok(context.includes(VIDEO_ARN), context.join(" "));
    });

    it("gives no Textract action: OCR stays off on the self-host in every region", () => {
      for (const g of host)
        for (const a of actions(g.statement)) assert.ok(!a.startsWith("textract:"), a);
    });

    it("requires IMDSv2 with a hop limit of 2, so the app container takes the role keyless", () => {
      const cdkJson = JSON.parse(read("cdk.json")) as { context: Json };
      const app = new App({
        context: { ...cdkJson.context, account: ACCOUNT, region: "me-central-1", ...extra },
        outdir: mkdtempSync(join(tmpdir(), "selfhost-imds-")),
      });
      buildSelfhostApp(
        app,
        (k) => app.node.tryGetContext(k) as unknown,
        () => {},
      );
      const options = app
        .synth()
        .stacks.flatMap((st) =>
          Object.values(
            (st.template as { Resources?: Record<string, { Type: string; Properties?: Json }> })
              .Resources ?? {},
          ),
        )
        .flatMap((r) => {
          if (r.Type === "AWS::EC2::LaunchTemplate")
            return [(r.Properties?.LaunchTemplateData as Json | undefined)?.MetadataOptions];
          if (r.Type === "AWS::EC2::Instance") return [r.Properties?.MetadataOptions];
          return [];
        })
        .filter(isObj);
      assert.equal(options.length, 1, JSON.stringify(options));
      assert.equal(options[0]?.HttpTokens, "required");
      assert.equal(options[0]?.HttpPutResponseHopLimit, IMDS_HOP_LIMIT);
      assert.equal(IMDS_HOP_LIMIT, 2);
    });
  });

describe("academorix-up on the host (Sentry by NAME, optional)", () => {
  const userData = hostBootstrap(
    loadEncoreResources(),
    "123.dkr.ecr.me-central-1.amazonaws.com/x",
    "me-central-1",
  );
  const up = /<<'ACADEMORIX_UP'\n([\s\S]*?)\nACADEMORIX_UP/.exec(userData.join("\n"))?.[1] ?? "";

  it("is valid bash", () => {
    assert.ok(up.startsWith("#!/bin/bash"));
    const r = spawnSync("bash", ["-n"], { input: up, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  });

  it("reads sentry-dsn by NAME, quietly, and never stops on it", () => {
    const { read: sentryRead } = sentryUp();
    assert.ok(up.includes(sentryRead));
    assert.ok(sentryRead.includes(`--name ${ssmRoot(STAGE)}/sentry-dsn `));
    assert.ok(sentryRead.endsWith('2>/dev/null) || SD=""'), "an unset DSN must not stop the start");
  });

  it("writes the Sentry variables only while the DSN is set, with value-free tags", () => {
    const run = (sd: string) => {
      const script = [
        "set -euo pipefail",
        `SD=${JSON.stringify(sd)}`,
        "TAG=abc123",
        "{",
        ...sentryUp().print,
        "}",
      ].join("\n");
      const r = spawnSync("bash", ["-c", script], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stderr, "", "no warning when unset");
      return r.stdout;
    };
    assert.equal(run(""), "");
    assert.equal(run("None"), "");
    assert.equal(
      run("https://k@o1.ingest.sentry.io/1"),
      `${HOST_ENV.sentryDsn}=https://k@o1.ingest.sentry.io/1\n${HOST_ENV.sentryEnvironment}=${SENTRY_ENVIRONMENT}\n${HOST_ENV.sentryRelease}=abc123\n`,
    );
  });
});

describe("academorix-up: region of every AWS call follows the stack", () => {
  for (const region of SELFHOST_REGIONS) {
    it(`names only ${region} (${region} host)`, () => {
      const userData = hostBootstrap(
        loadEncoreResources(),
        `123.dkr.ecr.${region}.amazonaws.com/x`,
        region,
      ).join("\n");
      assert.ok(userData.includes(`\nREGION=${region}\n`), "academorix-up sets REGION");
      assert.ok(userData.includes(`aws ssm get-parameter --region ${region} --name`), "first boot");
      for (const other of SELFHOST_REGIONS.filter((r) => r !== region))
        assert.ok(!userData.includes(other), `${other} appears in the ${region} host's user data`);
      const awsCalls = userData
        .split("\n")
        .filter((l) => /\baws (ssm|secretsmanager|ecr) /.test(l));
      assert.ok(awsCalls.length > 5);
      for (const l of awsCalls)
        assert.match(l, /--region ("\$REGION"|\$REGION|me-[a-z]+-1|eu-(south-1|west-3)) /, l);
    });
  }
});

describe("academorix-up: Cloudflare Tunnel in token mode (token file, never argv or env)", () => {
  const userData = hostBootstrap(
    loadEncoreResources(),
    "123.dkr.ecr.me-central-1.amazonaws.com/x",
    "me-central-1",
  );
  const up = /<<'ACADEMORIX_UP'\n([\s\S]*?)\nACADEMORIX_UP/.exec(userData.join("\n"))?.[1] ?? "";
  const lines = up.split("\n");
  const tunnelRun = lines.find((l) => l.includes("--name academorix-tunnel")) ?? "";

  it("reads the token by NAME from <root>/secrets/CloudflareTunnelToken", () => {
    assert.equal(ssmPaths.tunnelToken, `${ssmRoot(STAGE)}/secrets/${TUNNEL_TOKEN_NAME}`);
    assert.ok(up.includes(`--name ${ssmPaths.tunnelToken} --with-decryption`));
  });

  it("writes it only to a tmpfs file, mode 0400, owned by the container user", () => {
    const { write } = tunnelUp();
    for (const l of write) assert.ok(up.includes(l), l);
    const dir = TUNNEL_TOKEN_FILE.hostDir;
    assert.match(dir, /^\/run\//, "under /run (tmpfs)");
    assert.ok(write.some((l) => l === `printf '%s' "$TT" > ${dir}/token.new`));
    assert.ok(write.includes("unset TT"));
    assert.ok(
      write.some((l) =>
        l.includes(`chown ${TUNNEL_UID} ${dir}/token.new && chmod 0400 ${dir}/token.new`),
      ),
    );
  });

  it("runs cloudflared with --token-file, no env file and no token variable", () => {
    assert.ok(tunnelRun.endsWith(`run --token-file ${TUNNEL_TOKEN_FILE.containerDir}/token`));
    assert.ok(
      tunnelRun.includes(`-v ${TUNNEL_TOKEN_FILE.hostDir}:${TUNNEL_TOKEN_FILE.containerDir}:ro`),
    );
    assert.ok(!tunnelRun.includes("--env-file"), "the tunnel never gets the app's env file");
    assert.ok(!tunnelRun.includes("$TT") && !tunnelRun.includes("--token "));
    assert.ok(!up.includes("TUNNEL_TOKEN"), "no TUNNEL_TOKEN variable anywhere");
    assert.ok(!up.includes("credentials.json") && !up.includes("--config"));
  });

  it("keeps the tunnel token out of SECRET_JSON", () => {
    const sj = lines.find((l) => l.startsWith("SJ=")) ?? "";
    assert.ok(sj.includes(`select(.key != "${TUNNEL_TOKEN_NAME}")`), sj);
  });

  it("stops before touching any container when the token is unset", () => {
    const tokenRead = lines.findIndex((l) => l.startsWith("TT=$("));
    const firstDocker = lines.findIndex((l) => /^docker (pull|rm|run)/.test(l));
    assert.ok(tokenRead > 0 && firstDocker > tokenRead, "the token is read before any docker step");
    assert.ok(lines[tokenRead + 1]?.includes("exit 1"));
  });
});

describe("bootstrap wiring", () => {
  const script = read("bootstrap/bootstrap.sh");

  it("bounds the CloudFormation execution role with academorix-selfhost-boundary", () => {
    assert.match(script, new RegExp(`^BOUNDARY_NAME=${SELFHOST_BOUNDARY}$`, "m"));
    assert.match(script, /--custom-permissions-boundary "\$BOUNDARY_NAME"/);
    assert.match(script, /bootstrap\/selfhost-boundary\.json/);
  });

  it("refuses without the owner's yes", () => {
    assert.match(script, /^: "\$\{OWNER_YES_FIG88:\?/m);
  });

  it("creates every edge reader user the Data stack attaches a policy to", () => {
    const users = /^READER_USERS=\(([^)]*)\)$/m.exec(script)?.[1]?.split(/\s+/) ?? [];
    for (const b of loadEncoreResources().buckets.filter((x) => x.public))
      assert.ok(
        users.includes(edgeReaderUserName(b.name)),
        `${edgeReaderUserName(b.name)} missing`,
      );
  });

  for (const [label, pairBoundary, pairExec, REGIONS] of PAIRS)
    it(`lets the execution policy act in ${REGIONS.join(", ")} only, and read only our secrets there (${label})`, () => {
      const allow = pairExec.Statement.filter(
        (x) => x.Effect === "Allow" && list(x.Resource).includes("*") && x.Condition !== undefined,
      ).filter((x) => JSON.stringify(x.Condition).includes("aws:RequestedRegion"));
      assert.ok(allow.length > 0);
      for (const s of allow)
        assert.deepEqual(s.Condition, {
          StringEquals: { "aws:RequestedRegion": [...REGIONS] },
        });
      for (const doc of [pairExec, pairBoundary]) {
        const own = doc.Statement.find((x) => x.Sid === "OnlyOurOwnSecrets");
        assert.deepEqual(
          own?.NotResource,
          REGIONS.map((r) => `arn:aws:secretsmanager:${r}:ACCOUNT_ID:secret:academorix/*`),
        );
      }
    });

  it("takes the region as an argument or SELFHOST_REGION (required, no default), keeps one qualifier", () => {
    assert.match(script, /^REGION="\$\{POSITIONAL\[0\]:-\$\{SELFHOST_REGION:-\}\}"$/m);
    assert.doesNotMatch(script, /SELFHOST_REGION:-me-/);
    assert.match(script, /^ {2}me-central-1\)$/m);
    assert.match(script, /^ {2}eu-south-1\)$/m);
    assert.doesNotMatch(script, /^ {2}(?:me-south-1|eu-west-3)[ )]/m);
    // The ONE unsigned-region gate, read before the region cases and before any AWS call.
    assert.match(script, /^UNSIGNED_GATE="\$\(dirname "\$0"\)\/\.\.\/unsigned-regions\.txt"$/m);
    const gate = script.indexOf('grep -qxF -- "$REGION" "$UNSIGNED_GATE"');
    assert.ok(gate > 0 && gate < script.indexOf('case "$REGION" in'));
    assert.ok(gate < script.indexOf("aws sts get-caller-identity"));
    assert.match(script, /^ {4}CTX_INTERIM=\(-c interimEu=true\)$/m);
    assert.match(script, /^QUALIFIER=acashp$/m);
    assert.match(script, /^TOOLKIT=CDKToolkit-AcademorixSelfhost$/m);
    assert.match(script, /cdk bootstrap "aws:\/\/\$ACCOUNT\/\$REGION"/);
    assert.match(script, /-c region="\$REGION"/);
  });

  it("refuses a non-GCC region before any AWS call", () => {
    // A fake aws that records any call: the refusal must come first.
    const dir = mkdtempSync(join(tmpdir(), "selfhost-bootstrap-"));
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    for (const tool of ["aws", "pnpm"]) {
      writeFileSync(join(dir, tool), `#!/usr/bin/env bash\necho ${tool} >> "${calls}"\nexit 99\n`);
      chmodSync(join(dir, tool), 0o755);
    }
    const path = fileURLToPath(new URL("bootstrap/bootstrap.sh", ROOT));
    const env = {
      PATH: `${dir}:/usr/bin:/bin`,
      OWNER_YES_FIG88: "test-only",
      ACCOUNT,
    };
    for (const [args, extra] of [
      [["eu-west-1"], {}],
      [[], { SELFHOST_REGION: "us-east-1" }],
      [["me-central-2"], {}],
    ] as [string[], Record<string, string>][]) {
      const r = spawnSync("bash", [path, ...args], { encoding: "utf8", env: { ...env, ...extra } });
      assert.equal(r.status, 2, `${args.join(" ")} ${JSON.stringify(extra)}: ${r.stderr}`);
      assert.match(r.stderr, /not a GCC region/);
    }
    assert.equal(readFileSync(calls, "utf8"), "", "no aws or pnpm call");
    // A GCC region passes the check and reaches the (fake) account check, which stops it.
    const ok = spawnSync("bash", [path, "me-central-1"], { encoding: "utf8", env });
    assert.notEqual(ok.status, 2, ok.stderr);
    assert.equal(readFileSync(calls, "utf8"), "aws\n", "stopped at the first aws call");
  });

  it("reads the ONE gate file: a region added to a copy of it is refused, a missing one refuses all (ACA-3982 r7)", () => {
    const dir = mkdtempSync(join(tmpdir(), "selfhost-bootstrap-gate-"));
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    for (const tool of ["aws", "pnpm"]) {
      writeFileSync(join(dir, tool), `#!/usr/bin/env bash\necho ${tool} >> "${calls}"\nexit 99\n`);
      chmodSync(join(dir, tool), 0o755);
    }
    const copy = join(dir, "selfhost");
    mkdirSync(join(copy, "bootstrap"), { recursive: true });
    copyFileSync(
      fileURLToPath(new URL("bootstrap/bootstrap.sh", ROOT)),
      join(copy, "bootstrap", "bootstrap.sh"),
    );
    const env = { PATH: `${dir}:/usr/bin:/bin`, OWNER_YES_FIG88: "test-only", ACCOUNT };
    const run = (args: string[]) =>
      spawnSync("bash", [join(copy, "bootstrap", "bootstrap.sh"), ...args], {
        encoding: "utf8",
        env,
      });
    writeFileSync(join(copy, "unsigned-regions.txt"), "# test gate\nme-central-1\n");
    const gated = run(["me-central-1"]);
    assert.equal(gated.status, 2, gated.stderr);
    assert.match(gated.stderr, /region: me-central-1 is refused: it needs a new owner signature/);
    // Without the gate file every region is refused (fail closed), before any AWS call.
    rmSync(join(copy, "unsigned-regions.txt"));
    for (const args of [["me-central-1"], ["eu-south-1", "--interim-eu"]]) {
      const r = run(args);
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /unsigned-region gate .* could not be read; it fails closed/);
    }
    assert.equal(readFileSync(calls, "utf8"), "", "no aws or pnpm call");
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses a run without a region before any AWS call: there is no default (ACA-3987)", () => {
    const dir = mkdtempSync(join(tmpdir(), "selfhost-bootstrap-noregion-"));
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    for (const tool of ["aws", "pnpm"]) {
      writeFileSync(join(dir, tool), `#!/usr/bin/env bash\necho ${tool} >> "${calls}"\nexit 99\n`);
      chmodSync(join(dir, tool), 0o755);
    }
    const path = fileURLToPath(new URL("bootstrap/bootstrap.sh", ROOT));
    const env = { PATH: `${dir}:/usr/bin:/bin`, OWNER_YES_FIG88: "test-only", ACCOUNT };
    for (const [args, extra] of [
      [[], {}],
      [[], { SELFHOST_REGION: "" }],
      [[""], {}],
      [["--interim-eu"], {}],
      [[], { INTERIM_EU: "1" }],
      [["--move-back"], {}],
      [["--prepare-move-back"], {}],
    ] as [string[], Record<string, string>][]) {
      const r = spawnSync("bash", [path, ...args], { encoding: "utf8", env: { ...env, ...extra } });
      const where = `${JSON.stringify(args)} ${JSON.stringify(extra)}`;
      assert.equal(r.status, 2, `${where}: ${r.stderr}`);
      assert.match(
        r.stderr,
        /refused: the region is required, there is no default \(ACA-3987\)/,
        where,
      );
      assert.doesNotMatch(r.stderr, /WARNING: Interim EU hosting/, where);
    }
    assert.equal(readFileSync(calls, "utf8"), "", "no aws or pnpm call");
    // Each known region passes the region check and stops at the (fake) account check.
    for (const [args, extra] of [
      [["me-central-1"], {}],
      [[], { SELFHOST_REGION: "me-central-1" }],
      [["eu-south-1", "--interim-eu"], {}],
    ] as [string[], Record<string, string>][]) {
      writeFileSync(calls, "");
      const r = spawnSync("bash", [path, ...args], { encoding: "utf8", env: { ...env, ...extra } });
      assert.notEqual(r.status, 2, r.stderr);
      assert.equal(
        readFileSync(calls, "utf8"),
        "aws\n",
        `${args.join(" ")}: stopped at the first aws call`,
      );
    }
  });

  it("admits eu-south-1 only with --interim-eu / INTERIM_EU=1, loudly, and the flag only with it", () => {
    const dir = mkdtempSync(join(tmpdir(), "selfhost-bootstrap-eu-"));
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    for (const tool of ["aws", "pnpm"]) {
      writeFileSync(join(dir, tool), `#!/usr/bin/env bash\necho ${tool} >> "${calls}"\nexit 99\n`);
      chmodSync(join(dir, tool), 0o755);
    }
    const path = fileURLToPath(new URL("bootstrap/bootstrap.sh", ROOT));
    const env = { PATH: `${dir}:/usr/bin:/bin`, OWNER_YES_FIG88: "test-only", ACCOUNT };
    const run = (args: string[], extra: Record<string, string> = {}) =>
      spawnSync("bash", [path, ...args], { encoding: "utf8", env: { ...env, ...extra } });
    const refused: [string[], Record<string, string>, RegExp][] = [
      [["me-central-1", "--interim-eu"], {}, /only for the interim EU region \(eu-south-1\)/],
      [["--interim-eu"], {}, /the region is required, there is no default/],
      [["me-central-1"], { INTERIM_EU: "1" }, /only for the interim EU region/],
      [["eu-west-1", "--interim-eu"], {}, /not a GCC region/],
      [["eu-central-1", "--interim-eu"], {}, /not a GCC region/],
    ];
    // ACA-3982 waves r6, r7: every unsigned-region gate entry is refused with or without any flag,
    // before any AWS call
    for (const u of UNSIGNED_REGIONS)
      for (const [args, extra] of [
        [[u], {}],
        [[u, "--interim-eu"], {}],
        [["--interim-eu", u], {}],
        [[], { SELFHOST_REGION: u, INTERIM_EU: "1" }],
        [[], { SELFHOST_REGION: u }],
        [[u, "--move-back"], {}],
        [[u, "--prepare-move-back"], {}],
        [[u, "--move-back", "--interim-eu"], {}],
      ] as [string[], Record<string, string>][])
        refused.push([
          args,
          extra,
          new RegExp(
            `refused: region: ${u} is refused: it needs a new owner signature before any use`,
          ),
        ]);
    for (const eu of ["eu-south-1"])
      refused.push(
        [[eu], {}, new RegExp(`'${eu}' is not a GCC region.*needs --interim-eu`)],
        [[], { SELFHOST_REGION: eu }, /needs --interim-eu/],
        [[eu, "--interim"], {}, /unknown option/],
        [[eu, "me-south-1", "--interim-eu"], {}, /one region at most/],
        [[eu], { INTERIM_EU: "yes" }, /INTERIM_EU must be 1/],
      );
    for (const [args, extra, why] of refused) {
      const r = run(args, extra);
      assert.equal(r.status, 2, `${args.join(" ")} ${JSON.stringify(extra)}: ${r.stderr}`);
      assert.match(r.stderr, why, args.join(" "));
    }
    assert.equal(readFileSync(calls, "utf8"), "", "no aws or pnpm call");
    for (const eu of ["eu-south-1"])
      for (const [args, extra] of [
        [[eu, "--interim-eu"], {}],
        [["--interim-eu", eu], {}],
        [[], { SELFHOST_REGION: eu, INTERIM_EU: "1" }],
      ] as [string[], Record<string, string>][]) {
        writeFileSync(calls, "");
        const r = run(args, extra);
        assert.notEqual(r.status, 2, r.stderr);
        assert.match(
          r.stderr,
          new RegExp(
            `WARNING: Interim EU hosting \\(${eu}\\): personal data is served from the EU under the owner-signed interim package`,
          ),
        );
        assert.doesNotMatch(r.stderr, /real academy data|Oryx import|until the owner signs/i);
        assert.equal(readFileSync(calls, "utf8"), "aws\n", "stopped at the first aws call");
      }
  });

  for (const [label, , pairExec] of PAIRS)
    it(`makes the execution policy require the selfhost boundary on new roles (${label})`, () => {
      const s = pairExec.Statement.find((x) => x.Sid === "NewRolesAndUsersCarryTheBoundary");
      assert.deepEqual(s?.Condition, {
        StringNotEquals: { "iam:PermissionsBoundary": BOUNDARY_ARN_DOC },
      });
      assert.ok(!JSON.stringify(pairExec).includes("academorix-cdk-boundary"));
    });

  /**
   * What the fake aws's read-only `cloudformation describe-stacks` answers per EU region (the EU
   * guard, CTO 3 Dec): the stack lines it prints ("<name>\t<Qualifier or None>", as the CLI's text
   * output does), or "fail" for a check that cannot run (exit 255). A region left out has no stack.
   */
  type EuStacks = Partial<Record<"eu-south-1" | "eu-west-3", string[] | "fail">>;
  /**
   * Runs bootstrap.sh against a fake aws and pnpm on PATH: the fake aws answers the account check,
   * the EU guard's describe-stacks from `eu`, reports no existing policy or user, and keeps each
   * --policy-document it is handed, so the test sees the exact documents a run would apply.
   * Nothing reaches AWS.
   */
  const bootstrapRun = (args: string[], extra: Record<string, string> = {}, eu: EuStacks = {}) => {
    const dir = mkdtempSync(join(tmpdir(), "selfhost-bootstrap-apply-"));
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    for (const [region, answer] of Object.entries(eu))
      if (answer === "fail") writeFileSync(join(dir, `fail-${region}`), "");
      else writeFileSync(join(dir, `stacks-${region}`), answer.map((l) => `${l}\n`).join(""));
    writeFileSync(
      join(dir, "aws"),
      [
        "#!/usr/bin/env bash",
        `echo "aws $1 $2" >> "${calls}"`,
        'case "$1 $2" in',
        '  "sts get-caller-identity") echo "$ACCOUNT" ;;',
        '  "cloudformation describe-stacks")',
        '    region=""; query=""',
        '    while [ "$#" -gt 0 ]; do',
        '      case "$1" in --region) region="$2"; shift ;; --query) query="$2"; shift ;; esac',
        "      shift",
        "    done",
        `    echo "cf $region $query" >> "${calls}"`,
        `    if [ -e "${dir}/fail-$region" ]; then echo "Could not connect to the endpoint URL" >&2; exit 255; fi`,
        `    if [ -e "${dir}/stacks-$region" ]; then cat "${dir}/stacks-$region"; fi`,
        "    exit 0 ;;",
        '  "iam get-policy" | "iam get-user") exit 254 ;;',
        '  "iam create-user") ;;',
        '  "iam create-policy")',
        '    name=""; body=""',
        '    while [ "$#" -gt 0 ]; do',
        '      case "$1" in --policy-name) name="$2"; shift ;; --policy-document) body="$2"; shift ;; esac',
        "      shift",
        "    done",
        `    printf '%s' "$body" > "${dir}/applied-$name.json" ;;`,
        "  *) exit 98 ;;",
        "esac",
        "",
      ].join("\n"),
    );
    writeFileSync(join(dir, "pnpm"), `#!/usr/bin/env bash\necho "pnpm $*" >> "${calls}"\n`);
    for (const tool of ["aws", "pnpm"]) chmodSync(join(dir, tool), 0o755);
    const path = fileURLToPath(new URL("bootstrap/bootstrap.sh", ROOT));
    const r = spawnSync("bash", [path, ...args], {
      encoding: "utf8",
      env: { PATH: `${dir}:/usr/bin:/bin`, OWNER_YES_FIG88: "test-only", ACCOUNT, ...extra },
    });
    return { r, dir, calls: readFileSync(calls, "utf8") };
  };
  /** bootstrapRun that must succeed: the documents it applied, its calls and its stdout. */
  const applied = (args: string[], extra: Record<string, string> = {}, eu: EuStacks = {}) => {
    const { r, dir, calls } = bootstrapRun(args, extra, eu);
    assert.equal(r.status, 0, `${args.join(" ")} ${JSON.stringify(extra)}: ${r.stderr}`);
    const got = (name: string) => readFileSync(join(dir, `applied-${name}.json`), "utf8");
    return {
      boundary: got(SELFHOST_BOUNDARY),
      execPolicy: got("academorix-selfhost-cdk-execution"),
      calls,
      stdout: r.stdout,
    };
  };
  /** A committed document as bootstrap.sh hands it to aws (ACCOUNT_ID filled in). */
  const asApplied = (path: string) =>
    read(path)
      .replace(/ACCOUNT_ID/g, ACCOUNT)
      .trimEnd();
  const regionsIn = (text: string) =>
    [...new Set(text.match(/\b(?:me|eu|us|ap|af|ca|il|sa|mx)-[a-z]+-\d\b/g) ?? [])].sort();

  it("applies the DEFAULT pair without --interim-eu: no eu-* region in what it applies", () => {
    for (const [args, extra] of [
      [["me-central-1"], {}],
      [[], { SELFHOST_REGION: "me-central-1" }],
      [["me-central-1"], { INTERIM_EU: "0" }],
    ] as [string[], Record<string, string>][]) {
      const run = applied(args, extra);
      const where = `${args.join(" ")} ${JSON.stringify(extra)}`;
      assert.equal(run.boundary.trimEnd(), asApplied(DOCS.boundary), where);
      assert.equal(run.execPolicy.trimEnd(), asApplied(DOCS.execPolicy), where);
      for (const text of [run.boundary, run.execPolicy]) {
        assert.doesNotMatch(text, /eu-[a-z]+-\d/, where);
        assert.deepEqual(regionsIn(text), ["me-central-1"], where);
      }
      assert.match(run.stdout, /selfhost-boundary\.json\).*cdk-execution-policy\.json\): GCC only/);
      assert.match(run.calls, /^pnpm exec cdk bootstrap aws:\/\/\d{12}\/me-central-1 /m);
      assert.doesNotMatch(run.calls, /interimEu/);
      // The EU guard checked both EU regions (no stack there) before the IAM writes.
      assert.match(run.stdout, /== EU guard: no selfhost stack in eu-south-1 eu-west-3/);
      assert.deepEqual(
        [...run.calls.matchAll(/^cf (\S+) /gm)].map((m) => m[1]),
        ["eu-south-1", "eu-west-3"],
      );
      assert.ok(run.calls.indexOf("cf eu-west-3") < run.calls.indexOf("aws iam"), where);
    }
  });

  it("applies the EU-interim pair only with --interim-eu: exactly the four regions", () => {
    for (const eu of INTERIM_REGIONS)
      for (const [args, extra] of [
        [[eu, "--interim-eu"], {}],
        [[], { SELFHOST_REGION: eu, INTERIM_EU: "1" }],
      ] as [string[], Record<string, string>][]) {
        const run = applied(args, extra);
        const where = `${args.join(" ")} ${JSON.stringify(extra)}`;
        assert.equal(run.boundary.trimEnd(), asApplied(DOCS.boundaryEu), where);
        assert.equal(run.execPolicy.trimEnd(), asApplied(DOCS.execPolicyEu), where);
        for (const text of [run.boundary, run.execPolicy])
          assert.deepEqual(regionsIn(text), [...SELFHOST_REGIONS].sort(), where);
        assert.match(run.stdout, /-eu-interim\.json\).*-eu-interim\.json\): GCC .* and interim EU/);
        assert.match(
          run.calls,
          new RegExp(`^pnpm exec cdk bootstrap aws://\\d{12}/${eu} .* -c interimEu=true$`, "m"),
        );
      }
  });

  describe("EU guard: a GCC run is refused while the interim EU bootstrap is in place (CTO, 3 Dec)", () => {
    const TOOLKIT_LINE = "CDKToolkit-AcademorixSelfhost\tacashp";
    const APP_LINES = [
      "AcademorixSelfhostData-production\tNone",
      "AcademorixSelfhostApp-production\tNone",
    ];
    /** A refused run: exit 3, the reason on stderr, and no IAM write and no cdk bootstrap. */
    const refused = (
      args: string[],
      eu: EuStacks,
      why: RegExp,
      extra: Record<string, string> = {},
    ) => {
      const { r, calls } = bootstrapRun(args, extra, eu);
      const where = `${args.join(" ")} ${JSON.stringify(eu)}`;
      assert.equal(r.status, 3, `${where}: ${r.stderr}`);
      assert.match(r.stderr, why, where);
      assert.doesNotMatch(calls, /^aws iam /m, where);
      assert.doesNotMatch(calls, /^pnpm /m, where);
    };

    it("reads the EU regions with describe-stacks only, matching the toolkit by qualifier acashp", () => {
      assert.match(script, /^EU_REGIONS=\(eu-south-1 eu-west-3\)$/m);
      assert.match(script, /^APP_STACK_PREFIX=AcademorixSelfhost$/m);
      assert.match(script, /aws cloudformation describe-stacks --region "\$1"/);
      assert.match(script, /Parameters\[\?ParameterKey=='Qualifier'\]\.ParameterValue/);
      // The guard's only AWS calls besides the account check are describe-stacks (read-only).
      const guard = script.slice(
        script.indexOf("EU_REGIONS=("),
        script.indexOf("upsert_policy() {"),
      );
      assert.deepEqual(
        [...new Set(guard.match(/aws [a-z0-9-]+ [a-z0-9-]+/g))],
        ["aws cloudformation describe-stacks"],
      );
    });

    it("refuses without a flag while the selfhost toolkit (qualifier acashp) is in an EU region", () => {
      for (const eu of [
        { "eu-south-1": [TOOLKIT_LINE] },
        { "eu-west-3": [TOOLKIT_LINE] },
        // Found by its qualifier whatever the stack is called.
        { "eu-west-3": ["SomeOtherName\tacashp"] },
      ] as EuStacks[])
        for (const args of [["me-central-1"]])
          refused(
            args,
            eu,
            /refused: the interim EU bootstrap is still in place: eu-.*--move-back/,
          );
      refused([], { "eu-west-3": [TOOLKIT_LINE] }, /still in place/, {
        SELFHOST_REGION: "me-central-1",
      });
      refused(
        ["me-central-1"],
        { "eu-south-1": [TOOLKIT_LINE] },
        /still in place: eu-south-1\/CDKToolkit-AcademorixSelfhost\./,
      );
    });

    it("refuses without a flag while any AcademorixSelfhost* stack is in an EU region", () => {
      for (const eu of [
        { "eu-south-1": APP_LINES },
        { "eu-west-3": ["AcademorixSelfhostPubsub-production-1\tNone"] },
        { "eu-south-1": [TOOLKIT_LINE, ...APP_LINES] },
      ] as EuStacks[])
        refused(["me-central-1"], eu, /still in place: .*eu-[a-z]+-\d\/AcademorixSelfhost/);
    });

    it("fails closed: refused when the check cannot run in either EU region", () => {
      for (const eu of [
        { "eu-south-1": "fail" },
        { "eu-west-3": "fail" },
        { "eu-south-1": "fail", "eu-west-3": "fail" },
      ] as EuStacks[])
        for (const args of [["me-central-1"], ["me-central-1", "--move-back"]])
          refused(args, eu, /EU guard could not check eu-[a-z]+-\d .*fails closed/);
    });

    it("proceeds with the default pair when no selfhost stack is in either EU region", () => {
      const run = applied(
        ["me-central-1"],
        {},
        {
          // Unrelated stacks, and the default CDK toolkit with its own qualifier, do not count.
          "eu-south-1": ["SomethingElse\tNone", "CDKToolkit\thnb659fds"],
          "eu-west-3": [],
        },
      );
      assert.equal(run.boundary.trimEnd(), asApplied(DOCS.boundary));
      assert.equal(run.execPolicy.trimEnd(), asApplied(DOCS.execPolicy));
      assert.match(run.calls, /^pnpm exec cdk bootstrap aws:\/\/\d{12}\/me-central-1 /m);
    });

    it("--move-back is refused while an EU app stack is left, and proceeds when only the toolkit is", () => {
      for (const eu of [
        { "eu-south-1": [TOOLKIT_LINE, ...APP_LINES] },
        { "eu-west-3": ["AcademorixSelfhostMonitor-production\tNone"] },
      ] as EuStacks[])
        refused(
          ["me-central-1", "--move-back"],
          eu,
          /refused: --move-back while selfhost app stacks still exist in the EU: eu-/,
        );
      for (const eu of [
        { "eu-south-1": [TOOLKIT_LINE] },
        { "eu-west-3": [TOOLKIT_LINE] },
        {},
      ] as EuStacks[])
        for (const args of [
          ["me-central-1", "--move-back"],
          ["--move-back", "me-central-1"],
        ]) {
          const run = applied(args, {}, eu);
          const where = `${args.join(" ")} ${JSON.stringify(eu)}`;
          assert.equal(run.boundary.trimEnd(), asApplied(DOCS.boundary), where);
          assert.equal(run.execPolicy.trimEnd(), asApplied(DOCS.execPolicy), where);
          assert.match(run.stdout, /== EU guard \(--move-back\): no selfhost app stack/, where);
          assert.match(run.calls, /^pnpm exec cdk bootstrap aws:\/\/\d{12}\/me-central-1 /m, where);
          assert.doesNotMatch(run.calls, /interimEu|move-back/, where);
        }
    });

    it("--move-back never goes with --interim-eu or an EU region (refused before any AWS call)", () => {
      for (const [args, extra] of [
        [["me-central-1", "--move-back", "--interim-eu"], {}],
        [["me-central-1", "--move-back"], { INTERIM_EU: "1" }],
        [["eu-south-1", "--move-back", "--interim-eu"], {}],
        [["eu-west-3", "--move-back"], {}],
      ] as [string[], Record<string, string>][]) {
        const { r, calls } = bootstrapRun(args, extra);
        assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
        assert.match(
          r.stderr,
          /--move-back re-applies the GCC-only pair|needs --interim-eu|needs a new owner signature/,
        );
        assert.equal(calls, "", "no aws or pnpm call");
      }
    });

    it("leaves the --interim-eu path unaffected: no guard, even with EU stacks present", () => {
      for (const eu of INTERIM_REGIONS) {
        const run = applied(
          [eu, "--interim-eu"],
          {},
          {
            "eu-south-1": [TOOLKIT_LINE, ...APP_LINES],
            "eu-west-3": "fail",
          },
        );
        assert.equal(run.boundary.trimEnd(), asApplied(DOCS.boundaryEu));
        assert.doesNotMatch(run.calls, /^aws cloudformation |^cf /m);
        assert.doesNotMatch(run.stdout, /EU guard/);
      }
    });
  });

  describe("--prepare-move-back: the Gulf toolkit under the EU-interim pair (CTO, 3 Dec)", () => {
    const EU_PRESENT: EuStacks[] = [
      {
        "eu-south-1": [
          "CDKToolkit-AcademorixSelfhost\tacashp",
          "AcademorixSelfhostData-production\tNone",
        ],
      },
      { "eu-west-3": ["AcademorixSelfhostApp-production\tNone"], "eu-south-1": "fail" },
      {},
    ];

    it("with EU stacks present it NEVER applies the default pair: the EU-interim superset, Gulf toolkit", () => {
      for (const eu of EU_PRESENT)
        for (const [args, extra] of [
          [["me-central-1", "--prepare-move-back"], {}],
          [["--prepare-move-back", "me-central-1"], {}],
          [["--prepare-move-back"], { SELFHOST_REGION: "me-central-1" }],
        ] as [string[], Record<string, string>][]) {
          const run = applied(args, extra, eu);
          const where = `${args.join(" ")} ${JSON.stringify(extra)} ${JSON.stringify(eu)}`;
          assert.equal(run.boundary.trimEnd(), asApplied(DOCS.boundaryEu), where);
          assert.equal(run.execPolicy.trimEnd(), asApplied(DOCS.execPolicyEu), where);
          assert.notEqual(run.boundary.trimEnd(), asApplied(DOCS.boundary), where);
          assert.notEqual(run.execPolicy.trimEnd(), asApplied(DOCS.execPolicy), where);
          for (const text of [run.boundary, run.execPolicy])
            assert.deepEqual(regionsIn(text), [...SELFHOST_REGIONS].sort(), where);
          // No guard (it cuts nothing off), and the toolkit goes into the Gulf region, no EU flag.
          assert.doesNotMatch(run.calls, /^cf /m, where);
          assert.doesNotMatch(run.stdout, /EU guard/, where);
          assert.match(
            run.calls,
            /^pnpm exec cdk bootstrap aws:\/\/\d{12}\/me-central-1 .*-c region=me-central-1$/m,
            where,
          );
          assert.doesNotMatch(run.calls, /interimEu|eu-(south|west)/, where);
          assert.match(
            run.stdout,
            /-eu-interim\.json\).*-eu-interim\.json\): GCC .* and interim EU/,
          );
        }
    });

    it("is refused with an EU region, with --interim-eu and with --move-back, before any AWS call", () => {
      for (const [args, extra, why] of [
        [["eu-south-1", "--prepare-move-back"], {}, /--prepare-move-back is for the Gulf region/],
        [["eu-west-3", "--prepare-move-back"], {}, /needs a new owner signature/],
        [["--prepare-move-back"], { SELFHOST_REGION: "eu-south-1" }, /for the Gulf region/],
        [["eu-south-1", "--prepare-move-back", "--interim-eu"], {}, /never goes with --interim-eu/],
        [
          ["me-central-1", "--prepare-move-back"],
          { INTERIM_EU: "1" },
          /never goes with --interim-eu/,
        ],
        [["me-central-1", "--prepare-move-back", "--move-back"], {}, /or --move-back/],
      ] as [string[], Record<string, string>, RegExp][]) {
        const { r, calls } = bootstrapRun(args, extra);
        assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
        assert.match(r.stderr, why, args.join(" "));
        assert.equal(calls, "", "no aws or pnpm call");
      }
    });

    it("leaves the guard of a plain GCC run as it was: still refused while EU stacks exist", () => {
      const { r, calls } = bootstrapRun(["me-central-1"], {}, EU_PRESENT[0]);
      assert.equal(r.status, 3, r.stderr);
      assert.match(r.stderr, /interim EU bootstrap is still in place/);
      assert.doesNotMatch(calls, /^aws iam /m);
    });
  });
});

for (const [name, extra, REGION] of configs.filter(([, x]) => x.mailInboundAddress))
  describe(`assistant mail ingress (ACA-3137; ${name}): in the stack's region only`, () => {
    const ofType = (stacks: StackTemplate[], type: string) =>
      stacks.flatMap((st) =>
        Object.entries(st.resources)
          .filter(([, r]) => r.Type === type)
          .map(([id, r]) => ({ stack: st, id, props: r.Properties ?? {} })),
      );

    it("builds nothing without an address (empty = off)", () => {
      const without = Object.fromEntries(
        Object.entries(extra).filter(([k]) => k !== "mailInboundAddress"),
      );
      const { stacks, grants } = synth(without);
      for (const st of stacks)
        for (const r of Object.values(st.resources))
          assert.ok(!r.Type.startsWith("AWS::SES::"), `${st.name}: ${r.Type} without an address`);
      assert.ok(!grants.some((g) => (g.statement.Sid ?? "").includes("InboundMail")));
    });

    const { stacks, grants } = synth(extra);
    const mailTypes = [
      "AWS::SES::MailManagerIngressPoint",
      "AWS::SES::MailManagerRuleSet",
      "AWS::SES::MailManagerTrafficPolicy",
    ];
    const buckets = ofType(stacks, "AWS::S3::Bucket").filter((b) =>
      String(b.props.BucketName ?? "").startsWith("academorix-shp-assistant-mail-"),
    );

    it(`is in ${REGION} only, with no archive, relay, add-on, Lambda or SNS action`, () => {
      for (const t of mailTypes) {
        const found = ofType(stacks, t);
        assert.equal(found.length, 1, `${t}: exactly one`);
        assert.equal(found[0]!.stack.region, REGION, `${t} outside ${REGION}`);
      }
      assert.equal(buckets.length, 1, "exactly one mail bucket");
      assert.equal(buckets[0]!.stack.region, REGION);
      for (const t of [
        "AWS::SES::MailManagerArchive",
        "AWS::SES::MailManagerRelay",
        "AWS::SES::MailManagerAddonInstance",
        "AWS::SES::MailManagerAddonSubscription",
      ])
        assert.equal(ofType(stacks, t).length, 0, `${t} must not exist`);
    });

    it("keeps the bucket private, SSE-KMS with the data key, unversioned, expiring after a day", () => {
      const b = buckets[0]!.props;
      assert.deepEqual(b.PublicAccessBlockConfiguration, {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      });
      const enc = (b.BucketEncryption as Json).ServerSideEncryptionConfiguration as Json[];
      assert.equal(enc.length, 1);
      const rule = enc[0]!.ServerSideEncryptionByDefault as Json;
      assert.equal(rule.SSEAlgorithm, "aws:kms");
      assert.match(JSON.stringify(rule.KMSMasterKeyID), /DataKey/);
      assert.equal(enc[0]!.BucketKeyEnabled, true);
      assert.equal(b.VersioningConfiguration, undefined, "versioning would keep deleted mail");
      const rules = (b.LifecycleConfiguration as Json).Rules as Json[];
      const expire = rules.find((r) => r.ExpirationInDays !== undefined);
      assert.ok(expire, "no expiration rule");
      assert.equal(expire.ExpirationInDays, MAIL_INGRESS.retentionDays);
      assert.equal(MAIL_INGRESS.retentionDays, 1);
      assert.equal(expire.Status, "Enabled");
    });

    it("lets only Mail Manager's writer role put objects (bucket policy)", () => {
      const policies = ofType(stacks, "AWS::S3::BucketPolicy").filter(
        (p) => JSON.stringify(p.props.Bucket) === JSON.stringify({ Ref: buckets[0]!.id }),
      );
      assert.equal(policies.length, 1);
      const doc = policies[0]!.props.PolicyDocument as { Statement: Statement[] };
      const deny = doc.Statement.find((x) => x.Sid === "OnlyMailManagerWrites");
      assert.ok(deny);
      assert.equal(deny.Effect, "Deny");
      assert.deepEqual(actions(deny), ["s3:PutObject"]);
      assert.ok(deny.Condition?.ArnNotEquals?.["aws:PrincipalArn"]);
    });

    it("has a rule set whose ONLY action writes to that bucket's prefix, after SPF and DKIM PASS", () => {
      const rs = ofType(stacks, "AWS::SES::MailManagerRuleSet")[0]!.props;
      const rules = rs.Rules as Json[];
      assert.equal(rules.length, 1);
      const acts = rules[0]!.Actions as Json[];
      assert.equal(acts.length, 1);
      assert.deepEqual(Object.keys(acts[0]!), ["WriteToS3"]);
      const w = acts[0]!.WriteToS3 as Json;
      assert.deepEqual(w.S3Bucket, { Ref: buckets[0]!.id });
      assert.equal(w.S3Prefix, MAIL_INGRESS.prefix);
      assert.match(JSON.stringify(w.S3SseKmsKeyId), /DataKey/);
      assert.equal(w.ActionFailurePolicy, "DROP");
      const conds = JSON.stringify(rules[0]!.Conditions);
      assert.ok(conds.includes(`"Attribute":"RECIPIENT"`) && conds.includes(MAIL_ADDRESS));
      for (const v of ["SPF", "DKIM"])
        assert.ok(
          conds.includes(
            `{"VerdictExpression":{"Evaluate":{"Attribute":"${v}"},"Operator":"EQUALS","Values":["PASS"]}}`,
          ),
          `${v} PASS missing`,
        );
    });

    it("denies by default and admits the assistant's one address; the ingress point is OPEN with TLS required", () => {
      const tp = ofType(stacks, "AWS::SES::MailManagerTrafficPolicy")[0]!.props;
      assert.equal(tp.DefaultAction, "DENY");
      assert.equal(tp.MaxMessageSizeBytes, MAIL_INGRESS.maxMessageBytes);
      assert.deepEqual(tp.PolicyStatements, [
        {
          Action: "ALLOW",
          Conditions: [
            {
              StringExpression: {
                Evaluate: { Attribute: "RECIPIENT" },
                Operator: "EQUALS",
                Values: [MAIL_ADDRESS],
              },
            },
          ],
        },
      ]);
      const ip = ofType(stacks, "AWS::SES::MailManagerIngressPoint")[0]!.props;
      assert.equal(ip.Type, "OPEN");
      assert.equal(ip.TlsPolicy, "REQUIRED");
      assert.equal(ip.IngressPointConfiguration, undefined);
    });

    it("gives the host read + delete on the prefix only, a prefix-bound list, and kms:Decrypt via S3 for that bucket", () => {
      const host = grants.filter(
        (g) => g.statement.Effect === "Allow" && g.principals.some((p) => p.startsWith("HostRole")),
      );
      const rd = host.find((g) => g.statement.Sid === "ReadDeleteInboundMail");
      assert.ok(rd);
      assert.deepEqual([...actions(rd.statement)].sort(), ["s3:DeleteObject", "s3:GetObject"]);
      assert.deepEqual(resources(rd.statement), ["<ref>/inbound/*"]);
      const lb = host.find((g) => g.statement.Sid === "ListInboundMail");
      assert.ok(lb);
      assert.deepEqual(actions(lb.statement), ["s3:ListBucket"]);
      assert.deepEqual(lb.statement.Condition, {
        StringEquals: { "s3:prefix": `${MAIL_INGRESS.prefix}/` },
      });
      const dec = host.find((g) => g.statement.Sid === "DecryptInboundMail");
      assert.ok(dec);
      assert.deepEqual(actions(dec.statement), ["kms:Decrypt"]);
      assert.equal(
        dec.statement.Condition?.StringEquals?.["kms:ViaService"],
        `s3.${REGION}.amazonaws.com`,
      );
      assert.ok(dec.statement.Condition?.StringEquals?.["kms:EncryptionContext:aws:s3:arn"]);
      // The host never writes the mail bucket: its Objects grant names only the Encore buckets.
      const objects = host.find((g) => g.statement.Sid === "Objects");
      assert.equal(resources(objects!.statement).length, loadEncoreResources().buckets.length);
    });

    it("lets only SES (this account, a Mail Manager rule set) assume the writer, to put + encrypt only", () => {
      const roles = ofType(stacks, "AWS::IAM::Role").filter((r) =>
        r.id.includes("AssistantMailWriter"),
      );
      assert.equal(roles.length, 1);
      const trust = JSON.stringify(roles[0]!.props.AssumeRolePolicyDocument);
      assert.ok(trust.includes(`"Service":"ses.amazonaws.com"`));
      assert.ok(trust.includes(`"aws:SourceAccount":"${ACCOUNT}"`));
      assert.ok(trust.includes(`arn:aws:ses:${REGION}:${ACCOUNT}:mailmanager-rule-set/*`));
      const writer = grants.filter((g) => g.principals.some((p) => p === roles[0]!.id));
      const acts = writer.flatMap((g) => actions(g.statement)).sort();
      assert.deepEqual(acts, ["kms:Encrypt", "kms:GenerateDataKey", "s3:PutObject"]);
      const kms = writer.find((g) => g.statement.Sid === "MailManagerEncryptsInbound");
      assert.equal(
        kms?.statement.Condition?.StringEquals?.["kms:ViaService"],
        `s3.${REGION}.amazonaws.com`,
      );
    });
  });
