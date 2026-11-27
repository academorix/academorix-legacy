import { readFileSync } from "node:fs";

import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import { buildApp } from "../src/app.ts";
import {
  ciConfigFromContext,
  configFromContext,
  DEFAULT_ACCOUNT,
  DEFAULTS,
  FOOTBALL_V2_WEIGHTS_NOT_SHIPPED,
  GENERIC_WEIGHTS,
  PLATFORM_BUDGET,
} from "../src/config.ts";

/*
 * Template assertions for the video worker stacks (ADR 0045): no NAT, scale to zero, spot then
 * on-demand, encryption and blocked public access, 30-day logs, the least-privilege submit role,
 * OIDC-only CI roles, and the platform app's standard (infra/platform, ADR 0044): the same cdk.json
 * feature flags and CDK versions, stacks pinned to the account, its tags and SecureBucket, its
 * budgets stack instead of one here, and no Bedrock identity.
 */

/** Every App gets cdk.json's context, as `cdk synth` does (the permissions boundary among it). */
const CDK_CONTEXT = (
  JSON.parse(readFileSync(new URL("../cdk.json", import.meta.url), "utf8")) as {
    context: Record<string, unknown>;
  }
).context;
const newApp = () => new App({ context: CDK_CONTEXT });

const ENCORE_ROLE = `arn:aws:iam::${DEFAULT_ACCOUNT}:role/encore-staging-video-analysis`;
const ctx =
  (over: Record<string, string> = {}) =>
  (k: string) =>
    ({
      stage: "staging",
      imageTag: "abc1234",
      encoreServiceRoleArn: ENCORE_ROLE,
      ...over,
    })[k];

/** The worker stack exactly as `cdk synth` builds it (bin/app.ts → buildApp). */
function workerStack(over: Record<string, string> = {}) {
  return buildApp(newApp(), ctx(over)).worker!;
}
const synth = (over: Record<string, string> = {}) => Template.fromStack(workerStack(over));

const t = synth();

type Res = { Properties: Record<string, unknown> };
const resources = (type: string) => Object.values(t.findResources(type)) as Res[];

describe("network", () => {
  it("has no NAT gateway, public subnets only, and an S3 gateway endpoint", () => {
    expect(() => t.resourceCountIs("AWS::EC2::NatGateway", 0)).not.toThrow();
    expect(() => t.resourceCountIs("AWS::EC2::EIP", 0)).not.toThrow();
    for (const s of resources("AWS::EC2::Subnet"))
      expect(s.Properties.MapPublicIpOnLaunch).toBe(true);
    expect(() =>
      t.hasResourceProperties("AWS::EC2::VPCEndpoint", {
        VpcEndpointType: "Gateway",
        ServiceName: Match.objectLike({ "Fn::Join": Match.anyValue() }),
      }),
    ).not.toThrow();
    expect(() => t.resourceCountIs("AWS::EC2::VPCEndpoint", 1)).not.toThrow(); // no paid interface endpoints
  });

  it("the worker security group takes nothing in and sends HTTPS only", () => {
    const sg = resources("AWS::EC2::SecurityGroup").find((r) =>
      String(r.Properties.GroupDescription).startsWith("Academorix video worker"),
    )!;
    expect(sg.Properties.SecurityGroupIngress).toBeUndefined();
    expect(sg.Properties.SecurityGroupEgress).toEqual([
      expect.objectContaining({
        IpProtocol: "tcp",
        FromPort: 443,
        ToPort: 443,
        CidrIp: "0.0.0.0/0",
      }),
    ]);
    expect(() => t.resourceCountIs("AWS::EC2::SecurityGroupIngress", 0)).not.toThrow();
  });

  it("instances: encrypted root volume, IMDSv2 with hop limit 1", () => {
    expect(() =>
      t.hasResourceProperties("AWS::EC2::LaunchTemplate", {
        LaunchTemplateData: Match.objectLike({
          MetadataOptions: { HttpTokens: "required", HttpPutResponseHopLimit: 1 },
          BlockDeviceMappings: [
            Match.objectLike({ Ebs: Match.objectLike({ Encrypted: true, VolumeType: "gp3" }) }),
          ],
        }),
      }),
    ).not.toThrow();
  });
});

describe("AWS Batch", () => {
  it("two managed EC2 environments that scale from zero to a bounded maximum", () => {
    const ces = resources("AWS::Batch::ComputeEnvironment");
    expect(ces).toHaveLength(2);
    for (const ce of ces) {
      const r = ce.Properties.ComputeResources as Record<string, unknown>;
      expect(ce.Properties.Type).toBe("managed");
      expect(r.MinvCpus).toBe(0);
      expect(r.MaxvCpus).toBe(16); // per environment: the stack's ceiling is 2 x maxVcpus
      expect(r.InstanceTypes).toEqual(["g6.xlarge", "g6.2xlarge", "g5.xlarge"]);
      expect(r.Ec2Configuration).toEqual([{ ImageType: "ECS_AL2023_NVIDIA" }]);
    }
    const kinds = ces.map((ce) => {
      const r = ce.Properties.ComputeResources as Record<string, unknown>;
      return [r.Type, r.AllocationStrategy];
    });
    expect(kinds).toContainEqual(["SPOT", "SPOT_CAPACITY_OPTIMIZED"]);
    expect(kinds).toContainEqual(["EC2", "BEST_FIT_PROGRESSIVE"]);
  });

  it("the queue tries spot first and on-demand second", () => {
    const [q] = resources("AWS::Batch::JobQueue");
    expect(q!.Properties.JobQueueName).toBe("academorix-video-staging");
    const order = q!.Properties.ComputeEnvironmentOrder as {
      Order: number;
      ComputeEnvironment: unknown;
    }[];
    expect(order.map((o) => o.Order)).toEqual([1, 2]);
    const ces = t.findResources("AWS::Batch::ComputeEnvironment");
    const idOf = (o: { ComputeEnvironment: unknown }) =>
      (o.ComputeEnvironment as { Ref?: string; "Fn::GetAtt"?: string[] }).Ref ??
      (o.ComputeEnvironment as { "Fn::GetAtt": string[] })["Fn::GetAtt"][0];
    const typeOf = (id: string) =>
      (ces[id]!.Properties as Record<string, Record<string, unknown>>).ComputeResources!.Type;
    expect(order.map((o) => typeOf(idOf(o)!))).toEqual(["SPOT", "EC2"]);
  });

  it("the job: one GPU, a default timeout, retries only on spot reclaim, no weights in the image", () => {
    expect(() =>
      t.hasResourceProperties("AWS::Batch::JobDefinition", {
        JobDefinitionName: "academorix-video-worker-staging",
        Timeout: { AttemptDurationSeconds: 21_600 },
        RetryStrategy: {
          Attempts: 3,
          EvaluateOnExit: [
            { Action: "RETRY", OnStatusReason: "Host EC2*" },
            { Action: "EXIT", OnReason: "*" },
          ],
        },
        ContainerProperties: Match.objectLike({
          ResourceRequirements: Match.arrayWith([{ Type: "GPU", Value: "1" }]),
          User: "10001",
          Environment: Match.arrayWith([
            { Name: "WEIGHTS_KEY", Value: "models/rfdetr-small-coco/rf-detr-small.pth" },
            { Name: "WEIGHTS_SHA256", Value: GENERIC_WEIGHTS.sha256 },
          ]),
          LogConfiguration: Match.objectLike({ LogDriver: "awslogs" }),
        }),
      }),
    ).not.toThrow();
  });
});

describe("storage and logs", () => {
  it("ECR: scan on push, immutable tags, a lifecycle rule", () => {
    expect(() =>
      t.hasResourceProperties("AWS::ECR::Repository", {
        RepositoryName: "academorix-video-worker-staging",
        ImageScanningConfiguration: { ScanOnPush: true },
        ImageTagMutability: "IMMUTABLE",
        // AES-256 server-side encryption is ECR's default: CDK omits the block (never KMS-less plain).
        EncryptionConfiguration: Match.absent(),
        LifecyclePolicy: Match.objectLike({
          LifecyclePolicyText: Match.stringLikeRegexp("untagged"),
        }),
      }),
    ).not.toThrow();
  });

  it("the weights bucket: encrypted, every public access blocked, TLS only", () => {
    expect(() =>
      t.hasResourceProperties("AWS::S3::Bucket", {
        BucketEncryption: {
          ServerSideEncryptionConfiguration: [
            { ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } },
          ],
        },
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
        VersioningConfiguration: { Status: "Enabled" },
      }),
    ).not.toThrow();
    expect(() =>
      t.hasResourceProperties("AWS::S3::BucketPolicy", {
        PolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([
            Match.objectLike({
              Effect: "Deny",
              Condition: { Bool: { "aws:SecureTransport": "false" } },
            }),
          ]),
        }),
      }),
    ).not.toThrow();
  });

  it("logs are kept 30 days", () => {
    expect(() =>
      t.hasResourceProperties("AWS::Logs::LogGroup", {
        LogGroupName: "/academorix/video-worker/staging",
        RetentionInDays: 30,
      }),
    ).not.toThrow();
  });
});

describe("IAM", () => {
  const policiesOf = (roleName: string) => {
    const roles = t.findResources("AWS::IAM::Role", { Properties: { RoleName: roleName } });
    const id = Object.keys(roles)[0]!;
    const docs = Object.values(t.findResources("AWS::IAM::Policy")).filter((p) =>
      JSON.stringify((p as Res).Properties.Roles).includes(id),
    ) as Res[];
    return {
      role: roles[id] as Res,
      statements: docs.flatMap(
        (d) => (d.Properties.PolicyDocument as { Statement: Record<string, unknown>[] }).Statement,
      ),
    };
  };

  it("the submit role: trusted only by the Encore service role, three Batch actions", () => {
    const { role, statements } = policiesOf("academorix-video-submit-staging");
    expect(role.Properties.AssumeRolePolicyDocument).toEqual({
      Version: "2012-10-17",
      Statement: [{ Action: "sts:AssumeRole", Effect: "Allow", Principal: { AWS: ENCORE_ROLE } }],
    });
    const actions = statements.flatMap((s) => [s.Action].flat()).sort();
    expect(actions).toEqual(["batch:DescribeJobs", "batch:SubmitJob", "batch:TerminateJob"]);
    const submit = statements.find((s) => s.Action === "batch:SubmitJob")!;
    const res = JSON.stringify(submit.Resource);
    expect(res).toContain("JobQueue");
    expect(res).toContain("job-definition/academorix-video-worker-staging");
    expect(res).not.toContain('"*"');
    const terminate = statements.find((s) => s.Action === "batch:TerminateJob")!;
    expect(JSON.stringify(terminate.Resource)).toContain(":job/*");
    // Only video jobs: TerminateJob honours the job's tags (BatchRunner tags component=video-worker).
    expect(terminate.Condition).toEqual({
      StringEquals: { "aws:ResourceTag/component": "video-worker" },
    });
    for (const s of statements) expect(s.Effect).toBe("Allow");
  });

  it("the job role reads only the weights, only through the gateway endpoint", () => {
    const docs = Object.values(t.findResources("AWS::IAM::Policy")) as Res[];
    const jobPolicy = docs.find((d) => JSON.stringify(d.Properties.Roles).includes("JobRole"))!;
    const st = (jobPolicy.Properties.PolicyDocument as { Statement: Record<string, unknown>[] })
      .Statement;
    expect(st).toHaveLength(1);
    expect(st[0]!.Action).toBe("s3:GetObject");
    expect(JSON.stringify(st[0]!.Resource)).toContain("/models/*");
    expect(st[0]!.Condition).toEqual({
      StringEquals: { "aws:SourceVpce": expect.anything() },
    });
  });
});

describe("cost guard and tags", () => {
  it("no budget here: the platform's AcademorixBudgets holds the video-worker component's", () => {
    // One budgets stack per account (infra/platform, us-east-1), which also activates the cost
    // allocation tags; this app neither makes a budget nor activates tags itself.
    for (const { name, tpl } of all()) {
      expect([name, Object.keys(tpl.findResources("AWS::Budgets::Budget")).length]).toEqual([
        name,
        0,
      ]);
      expect([name, JSON.stringify(tpl.toJSON())]).not.toEqual([
        name,
        expect.stringContaining("updateCostAllocationTagsStatus"),
      ]);
    }
    // The entry the platform's budgets config needs filters on the tag this stack sets.
    expect(PLATFORM_BUDGET).toEqual({ component: "video-worker", monthlyUsd: 150 });
    expect(JSON.stringify(t.toJSON())).toContain(
      `{"Key":"component","Value":"${PLATFORM_BUDGET.component}"}`,
    );
  });

  it("every taggable resource carries the platform's four tags", () => {
    const want = [
      { Key: "app", Value: "academorix" },
      { Key: "component", Value: "video-worker" },
      { Key: "env", Value: "staging" },
      { Key: "managed-by", Value: "cdk" },
    ];
    for (const type of ["AWS::EC2::VPC", "AWS::S3::Bucket", "AWS::ECR::Repository"])
      for (const r of resources(type))
        expect([type, r.Properties.Tags]).toEqual([type, expect.arrayContaining(want)]);
  });

  it("every taggable resource carries the component tag", () => {
    // CDK's own custom-resource provider roles are raw resources without tag support; ours are tagged.
    const untagged = Object.entries(t.toJSON().Resources as Record<string, Res & { Type: string }>)
      .filter(([, r]) =>
        ["AWS::EC2::VPC", "AWS::S3::Bucket", "AWS::ECR::Repository", "AWS::IAM::Role"].includes(
          r.Type,
        ),
      )
      .filter(([id]) => !id.startsWith("CustomVpcRestrictDefaultSG"))
      .filter(
        ([, r]) =>
          !JSON.stringify(r.Properties.Tags ?? []).includes(
            '{"Key":"component","Value":"video-worker"}',
          ),
      )
      .map(([id]) => id);
    expect(untagged).toEqual([]);
  });
});

describe("parameters", () => {
  it("the region is a parameter (me-central-1 by default, eu-west-1 as the fallback)", () => {
    expect(configFromContext(ctx()).region).toBe("me-central-1");
    expect(configFromContext(ctx({ region: "eu-west-1" })).region).toBe("eu-west-1");
  });

  it("refuses to synth without the deploy-time values, or with bad ones", () => {
    expect(() => configFromContext((k) => ({ stage: "staging" })[k])).toThrow(
      /encoreServiceRoleArn, imageTag \(/,
    );
    expect(() => configFromContext(ctx({ account: "12345" }))).toThrow(/account/);
    expect(() => configFromContext(ctx({ stage: "dev" }))).toThrow(/stage/);
    expect(() => configFromContext(ctx({ weightsSha256: "abc" }))).toThrow(/64 hex/);
    expect(() => configFromContext(ctx({ instanceTypes: "p5.48xlarge" }))).toThrow(/GPU types/);
    expect(() => configFromContext(ctx({ maxVcpus: "1000" }))).toThrow(/maxVcpus/);
  });

  it("the detector defaults to the generic RF-DETR Small COCO weights; the football fine-tune is refused (ADR 0073)", () => {
    const c = configFromContext(ctx());
    expect([c.weightsKey, c.weightsSha256]).toEqual([
      GENERIC_WEIGHTS.objectKey,
      GENERIC_WEIGHTS.sha256,
    ]);
    expect(GENERIC_WEIGHTS).toMatchObject({
      registerKey: "rfdetr-small-coco",
      licence: "Apache-2.0",
    });
    expect(GENERIC_WEIGHTS.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(GENERIC_WEIGHTS.sourceUrl).toMatch(
      /^https:\/\/repo\.roboflow\.com\/rfdetr\/small_coco\//,
    );
    expect(JSON.stringify(DEFAULTS)).not.toContain("football");
    expect(() =>
      configFromContext(ctx({ weightsKey: FOOTBALL_V2_WEIGHTS_NOT_SHIPPED.objectKey })),
    ).toThrow(/not shipped/);
    expect(() =>
      configFromContext(ctx({ weightsSha256: FOOTBALL_V2_WEIGHTS_NOT_SHIPPED.sha256 })),
    ).toThrow(/not shipped/);
  });
});

describe("CI stack (GitHub OIDC)", () => {
  const synthCi = (stages: string, over: Record<string, string> = {}) =>
    Template.fromStack(buildApp(newApp(), (k) => ({ stack: "ci", stages, ...over })[k]).ci!);
  const c = synthCi("staging,production");
  type Statement = { Sid?: string; Action: string | string[]; Resource: unknown };
  const statementsOf = (tpl: Template, roleName: string) => {
    const roles = tpl.findResources("AWS::IAM::Role", { Properties: { RoleName: roleName } });
    const id = Object.keys(roles)[0]!;
    return (Object.values(tpl.findResources("AWS::IAM::Policy")) as Res[])
      .filter((p) => JSON.stringify(p.Properties.Roles).includes(id))
      .flatMap((p) => (p.Properties.PolicyDocument as { Statement: Statement[] }).Statement);
  };
  const roleNames = (tpl: Template) =>
    (Object.values(tpl.findResources("AWS::IAM::Role")) as Res[]).map((r) => r.Properties.RoleName);

  it("no IAM users or access keys; each role trusts exactly video-worker.yml on main in its Environment", () => {
    expect(() => c.resourceCountIs("AWS::IAM::User", 0)).not.toThrow();
    expect(() => c.resourceCountIs("AWS::IAM::AccessKey", 0)).not.toThrow();
    for (const stage of ["staging", "production"])
      expect(() =>
        c.hasResourceProperties("AWS::IAM::Role", {
          RoleName: `academorix-video-ci-${stage}`,
          AssumeRolePolicyDocument: Match.objectLike({
            Statement: [
              Match.objectLike({
                Action: "sts:AssumeRoleWithWebIdentity",
                Condition: {
                  StringEquals: {
                    "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                    "token.actions.githubusercontent.com:sub": `repo:academorix@298895523/academorix-legacy@1394036842:environment:${stage}:job_workflow_ref:academorix/academorix-legacy/.github/workflows/video-worker.yml@refs/heads/main`,
                  },
                },
              }),
            ],
          }),
        }),
      ).not.toThrow();
    // No wildcard subject, and never the old mutable form (it matches nothing in this repository).
    expect(JSON.stringify(c.toJSON())).not.toContain("StringLike");
    expect(JSON.stringify(c.toJSON())).not.toContain("repo:academorix/academorix-legacy:");
    expect(JSON.stringify(c.toJSON())).not.toContain("figentra");
  });

  it("creates only the stages it is told to: a production-only account never gets a staging role", () => {
    expect(() => ciConfigFromContext(() => undefined)).toThrow(/stages/);
    expect(() => ciConfigFromContext((k) => ({ stages: "dev" })[k])).toThrow(/stages/);
    expect(() =>
      ciConfigFromContext((k) => ({ stages: "staging", githubSubPrefix: "repo:*" })[k]),
    ).toThrow(/githubSubPrefix/);
    expect(roleNames(synthCi("production"))).toEqual(["academorix-video-ci-production"]);
    expect(roleNames(synthCi("staging"))).toEqual(["academorix-video-ci-staging"]);
  });

  it("assumes only the CDK deploy and file-publishing roles of the GPU region, never cdk-hnb659fds-*", () => {
    for (const stage of ["staging", "production"]) {
      const st = statementsOf(c, `academorix-video-ci-${stage}`);
      const assume = st.filter((s) => [s.Action].flat().includes("sts:AssumeRole"));
      expect(assume).toHaveLength(1);
      const arns = JSON.stringify(assume[0]!.Resource);
      for (const kind of ["deploy-role", "file-publishing-role"])
        expect(arns).toContain(`cdk-hnb659fds-${kind}-`);
      expect(arns).not.toMatch(/cdk-hnb659fds-(lookup-role|image-publishing-role|cfn-exec-role)/);
      expect(arns).not.toContain("cdk-hnb659fds-*");
      // No budget stack in us-east-1 any more: the GPU region's roles only.
      expect(arns).not.toContain("us-east-1");
      expect(arns).toContain(`-${DEFAULT_ACCOUNT}-me-central-1`);
      for (const a of st.flatMap((s) => [s.Action].flat()))
        expect(a).not.toMatch(/^(\*|[a-z0-9]+:\*)$/);
    }
  });

  it("cdk diff reads only its own stage's worker stack; image push only to its own repository", () => {
    const st = statementsOf(c, "academorix-video-ci-staging");
    const read = JSON.stringify(st.find((s) => s.Sid === "ReadTheStageStacksForDiff")!.Resource);
    expect(read).toContain("stack/AcademorixVideoWorker-staging/*");
    expect(read).not.toContain("Budget");
    expect(read).not.toContain("production");
    expect(read).not.toContain('"*"');
    const push = JSON.stringify(st.find((s) => s.Sid === "PushTheWorkerImage")!.Resource);
    expect(push).toContain("repository/academorix-video-worker-staging");
    expect(push).not.toContain("production");
    const prodPull = JSON.stringify(
      statementsOf(c, "academorix-video-ci-production").find((s) => s.Sid === "PullWorkerImages")!
        .Resource,
    );
    expect(prodPull).toContain("academorix-video-worker-staging");
  });

  it("one GitHub OIDC provider per account: takes the existing ARN, else a native one (no Lambda)", () => {
    const arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com";
    const taken = synthCi("staging", { githubOidcProviderArn: arn });
    expect(() => taken.resourceCountIs("AWS::IAM::OIDCProvider", 0)).not.toThrow();
    expect(() => taken.resourceCountIs("Custom::AWSCDKOpenIdConnectProvider", 0)).not.toThrow();
    expect(JSON.stringify(taken.toJSON())).toContain(arn);
    expect(() => c.resourceCountIs("AWS::IAM::OIDCProvider", 1)).not.toThrow();
    expect(() => c.resourceCountIs("AWS::Lambda::Function", 0)).not.toThrow();
  });

  it("the worker stack has no IAM user or access key either", () => {
    expect(() => t.resourceCountIs("AWS::IAM::User", 0)).not.toThrow();
    expect(() => t.resourceCountIs("AWS::IAM::AccessKey", 0)).not.toThrow();
  });
});

describe("the platform account rules (infra/platform bootstrap, PR #887)", () => {
  it("cdk.json names the account's boundary", () => {
    expect(CDK_CONTEXT["@aws-cdk/core:permissionsBoundary"]).toEqual({
      name: "academorix-cdk-boundary",
    });
  });

  it("every role in every stack carries academorix-cdk-boundary and an Academorix name", () => {
    let roles = 0;
    const named: string[] = [];
    for (const { name, tpl } of all()) {
      expect(name).toMatch(/^Academorix/);
      for (const [id, r] of Object.entries(tpl.findResources("AWS::IAM::Role")) as [
        string,
        Res,
      ][]) {
        roles++;
        expect([name, id, JSON.stringify(r.Properties.PermissionsBoundary ?? null)]).toEqual([
          name,
          id,
          expect.stringContaining(":policy/academorix-cdk-boundary"),
        ]);
        // An explicit name starts with academorix-; an unnamed role gets `<stack name>-…`.
        if (r.Properties.RoleName !== undefined) named.push(String(r.Properties.RoleName));
      }
    }
    expect(roles).toBeGreaterThanOrEqual(5);
    expect(named.filter((n) => !/^(academorix-|Academorix)/.test(n))).toEqual([]);
  });

  it("inline policies only: no customer-managed policy, IAM user or secret", () => {
    for (const { name, tpl } of all())
      for (const type of [
        "AWS::IAM::ManagedPolicy",
        "AWS::IAM::User",
        "AWS::IAM::AccessKey",
        "AWS::SecretsManager::Secret",
      ])
        expect([name, type, Object.keys(tpl.findResources(type)).length]).toEqual([name, type, 0]);
  });

  it("no Bedrock identity: the platform's AcademorixBedrockAccess owns the academorix-bedrock user", () => {
    for (const { name, tpl } of all()) {
      const json = JSON.stringify(tpl.toJSON()).toLowerCase();
      expect([name, json.includes("bedrock")]).toEqual([name, false]);
    }
  });
});

/** The default catalog of pnpm-workspace.yaml (the one version of each dependency): name -> version. */
function catalogVersions(names: string[]): Record<string, string> {
  const yaml = readFileSync(new URL("../../../pnpm-workspace.yaml", import.meta.url), "utf8");
  const block = /^catalog:\n((?:[ #].*\n|\n)*)/m.exec(yaml)?.[1] ?? "";
  const found: Record<string, string> = {};
  for (const name of names) {
    const m = new RegExp(`^  "?${name}"?: *"?([^"\\s#]+)"?`, "m").exec(block);
    if (!m) throw new Error(`${name} is not in the pnpm workspace catalog`);
    found[name] = m[1]!;
  }
  return found;
}

describe("the platform app's standard (infra/platform, ADR 0044)", () => {
  /** infra/platform/cdk.json's context at origin/feat/infra-platform cd772b26f (#887). */
  const PLATFORM_CONTEXT = {
    "@aws-cdk/aws-iam:minimizePolicies": true,
    "@aws-cdk/core:checkSecretUsage": true,
    "@aws-cdk/aws-s3:createDefaultLoggingPolicy": true,
    "@aws-cdk/aws-ec2:restrictDefaultSecurityGroup": true,
    "@aws-cdk/aws-kms:aliasNameRef": true,
    "@aws-cdk/aws-ecs:disableEcsImdsBlocking": true,
    "@aws-cdk/aws-ecs:enableImdsBlockingDeprecatedFeature": false,
    "@aws-cdk/aws-s3:serverAccessLogsUseBucketPolicy": true,
    "@aws-cdk/aws-rds:preventRenderingDeprecatedCredentials": true,
    "@aws-cdk/aws-ec2:ebsDefaultGp3Volume": true,
    "@aws-cdk/aws-ecs:removeDefaultDeploymentAlarm": true,
    "@aws-cdk/core:defaultCrossStackReferences": "strong",
    "@aws-cdk/core:permissionsBoundary": { name: "academorix-cdk-boundary" },
  };

  it("cdk.json carries exactly the platform's feature flags and boundary", () => {
    expect(CDK_CONTEXT).toEqual(PLATFORM_CONTEXT);
  });

  it("the same aws-cdk-lib, constructs and aws-cdk versions as the platform", () => {
    // Every version lives in the pnpm workspace catalog (pnpm-workspace.yaml): both infra packages say
    // `catalog:`, so there is exactly one version of each, and the catalog pins it exactly.
    const read = (rel: string) =>
      JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as {
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
    const own = read("../package.json");
    const platform = read("../../platform/package.json");
    expect(own.dependencies).toEqual({ "aws-cdk-lib": "catalog:", constructs: "catalog:" });
    expect(own.devDependencies["aws-cdk"]).toBe("catalog:");
    expect(platform.dependencies["aws-cdk-lib"]).toBe("catalog:");
    expect(platform.dependencies.constructs).toBe("catalog:");
    expect(platform.devDependencies["aws-cdk"]).toBe("catalog:");
    const catalog = catalogVersions(["aws-cdk-lib", "constructs", "aws-cdk"]);
    for (const [name, version] of Object.entries(catalog))
      expect([name, /^\d+\.\d+\.\d+$/.test(version)]).toEqual([name, true]);
  });

  it("every stack is pinned to the KS account and its region, with termination protection", () => {
    const worker = workerStack();
    const ci = buildApp(newApp(), (k) => ({ stack: "ci", stages: "staging" })[k]).ci!;
    for (const s of [worker, ci]) {
      expect([s.stackName, s.account, s.region]).toEqual([
        s.stackName,
        DEFAULT_ACCOUNT,
        "me-central-1",
      ]);
      expect(s.terminationProtection).toBe(true);
    }
    expect(workerStack({ region: "eu-west-1" }).region).toBe("eu-west-1");
    expect(workerStack({ account: "123456789012" }).account).toBe("123456789012");
    // The AZs come from context, never a lookup: synth needs no AWS credentials.
    expect(worker.availabilityZones).toEqual(["me-central-1a", "me-central-1b", "me-central-1c"]);
  });

  it("the weights bucket is the platform's SecureBucket: ACLs off, TLS 1.2+, tidy lifecycle, access logs", () => {
    const buckets = t.findResources("AWS::S3::Bucket");
    const [weightsId, weights] = Object.entries(buckets).find(([id]) =>
      id.startsWith("Weights"),
    ) as [string, Res];
    expect(weights.Properties).toMatchObject({
      OwnershipControls: { Rules: [{ ObjectOwnership: "BucketOwnerEnforced" }] },
      LoggingConfiguration: expect.anything(),
      LifecycleConfiguration: {
        Rules: expect.arrayContaining([
          expect.objectContaining({
            Id: "tidy",
            AbortIncompleteMultipartUpload: { DaysAfterInitiation: 7 },
            NoncurrentVersionExpiration: { NoncurrentDays: 90 },
          }),
        ]),
      },
    });
    expect(
      (weights.Properties.LoggingConfiguration as { DestinationBucketName: { Ref: string } })
        .DestinationBucketName.Ref,
    ).toMatch(/^AccessLogs/);
    const policy = Object.values(t.findResources("AWS::S3::BucketPolicy")).find((p) =>
      JSON.stringify((p as Res).Properties.Bucket).includes(weightsId),
    ) as Res;
    expect(JSON.stringify(policy.Properties.PolicyDocument)).toContain(
      '"NumericLessThan":{"s3:TlsVersion":1.2}',
    );
  });

  it("a stopped container's writable layer goes after 1 minute, not 3 hours (worker killed mid-job)", () => {
    const [lt] = resources("AWS::EC2::LaunchTemplate");
    const userData = JSON.stringify(
      (lt!.Properties.LaunchTemplateData as { UserData: unknown }).UserData,
    );
    // Batch takes MIME multi-part user data only.
    expect(userData).toContain("multipart/mixed");
    expect(userData).toContain("ECS_ENGINE_TASK_CLEANUP_WAIT_DURATION=1m");
  });
});

describe("CI wiring (.github/workflows/video-worker.yml)", () => {
  const wf = readFileSync(
    new URL("../../../.github/workflows/video-worker.yml", import.meta.url),
    "utf8",
  );
  /** One job's block: from its `  <name>:` line to the next job. */
  const job = (name: string) => {
    const m = new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z][a-z0-9-]*:\\n|$)`).exec(wf);
    if (!m) throw new Error(`no job ${name}`);
    return m[1]!;
  };

  it("production waits for the shared approval gate, as infra-platform.yml does", () => {
    const gate = job("approve-production");
    expect(gate).toContain("uses: ./.github/workflows/approve-production.yml");
    expect(gate).toMatch(/permissions:\s+contents: read\s+issues: write/);
    expect(gate).toMatch(/what: video-worker/);
    const deploy = job("deploy-production");
    expect(deploy).toMatch(/needs: \[approve-production\]/);
    expect(deploy).toContain("environment: production");
    // Staging never waits.
    expect(job("deploy-staging")).not.toContain("approve-production");
  });

  it("every job that assumes a role prints its OIDC claims first and takes its context from ci-context.sh", () => {
    for (const name of ["image", "deploy-staging", "deploy-production"]) {
      const j = job(name);
      const subject = j.indexOf("infra/video-analysis/scripts/oidc-subject.sh");
      const login = j.indexOf("aws-actions/configure-aws-credentials");
      expect([name, subject > 0 && subject < login]).toEqual([name, true]);
    }
    for (const name of ["deploy-staging", "deploy-production"])
      expect(job(name)).toContain("infra/video-analysis/scripts/ci-context.sh worker");
  });

  it("deploys only the worker stack: no budget stack, no budget email", () => {
    expect(wf).not.toMatch(/AcademorixVideoBudget|BUDGET_ALERT_EMAIL|budgetEmail/);
  });
});

const all = () => {
  const ci = buildApp(newApp(), (k) => ({ stack: "ci", stages: "staging,production" })[k]).ci!;
  return [workerStack(), ci].map((s) => ({ name: s.stackName, tpl: Template.fromStack(s) }));
};
