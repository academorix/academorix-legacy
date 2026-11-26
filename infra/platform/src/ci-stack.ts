import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import {
  DEPLOY_REGIONS,
  DEPLOY_WORKFLOW,
  secretNames,
  UAE_REGION,
  type PlatformConfig,
} from "./config.ts";
import { tagAll } from "./constructs/common.ts";

/*
 * GitHub OIDC roles for `.github/workflows/infra-platform.yml` (ADR 0044 §10). No AWS keys exist
 * anywhere. The owner deploys this stack ONCE with admin credentials (`scripts/bootstrap.sh`, which
 * also runs `cdk bootstrap` in the three regions); afterwards CI keeps it up to date like any other
 * stack.
 *
 * - `academorix-infra-plan`: jobs of THIS workflow file only (`job_workflow_ref` infra-platform.yml), on a
 *   pull request of this repository or on `main` (nightly drift). Pinned (ACA-2148): ci.yml `verify` holds
 *   `id-token: write` on our own runners, so an unpinned plan subject would let that job, or anyone with
 *   root on the box while it runs, assume this role.
 *   Read-only and narrow: CloudFormation reads + drift detection, the describe calls drift needs,
 *   bucket discovery (names, tags, regions; never object reads) and secret METADATA (never a value).
 *   It cannot assume the CDK bootstrap roles, so a pull request can never deploy.
 * - `academorix-infra-deploy-staging` / `-production`: only jobs of THIS workflow file on `main`
 *   (`job_workflow_ref` academorix/academorix-legacy/.github/workflows/infra-platform.yml@refs/heads/main)
 *   in the GitHub Environment `staging` / `production`; production also waits for `approve-production`
 *   (the shared approval gate, .github/workflows/approve-production.yml).
 *   They assume the CDK deploy and file-publishing roles in the three regions (not the lookup role,
 *   which is ReadOnlyAccess), plus the same discovery and readiness reads. Another workflow, a branch or a fork can't use them.
 *
 * Subjects: the repository uses GitHub's immutable OIDC subject (`githubSubPrefix`, owner and repo
 * ids). Pinning `job_workflow_ref` needs the repository's sub customisation to include it (runbook
 * §3: `gh api -X PUT …/actions/oidc/customization/sub`); the sub then reads
 * `<prefix>:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/infra-platform.yml@refs/heads/main`
 * (matched literally; only a pull request's ref keeps a wildcard, for its number).
 */

/**
 * The Docker Hub credential the registry gate reads (metadata only), in the UAE region where
 * `scripts/ci-context.sh` checks it. Two ARNs: Secrets Manager appends exactly six random characters to
 * the name, and for a secret that does not exist yet (the first run, before AcademorixRegistry has made
 * it) it can authorise only against the name without a suffix, so a suffix-only ARN would answer
 * AccessDenied instead of ResourceNotFound.
 */
export const dockerHubCredentialArns = (account: string) => [
  `arn:aws:secretsmanager:${UAE_REGION}:${account}:secret:${secretNames.dockerHub}`,
  `arn:aws:secretsmanager:${UAE_REGION}:${account}:secret:${secretNames.dockerHub}-??????`,
];

/** The CDK bootstrap roles a deploy assumes (the permissions boundary allows exactly these). */
export const CDK_ASSUMABLE_ROLES = ["deploy-role", "file-publishing-role"] as const;

export const roleNames = {
  plan: "academorix-infra-plan",
  deploy: (env: "staging" | "production") => `academorix-infra-deploy-${env}`,
} as const;

export interface CiStackProps extends StackProps {
  config: PlatformConfig;
}

export class CiStack extends Stack {
  constructor(scope: Construct, id: string, props: CiStackProps) {
    super(scope, id, props);
    const c = props.config;
    tagAll(this, "ci", "account");

    const host = "token.actions.githubusercontent.com";
    // The account allows one provider per URL: reuse one that exists (the video worker's CI stack
    // may have made it; bootstrap.sh finds it and passes its ARN), else create it natively (no Lambda).
    const providerArn = c.githubOidcProviderArn
      ? c.githubOidcProviderArn
      : new iam.OidcProviderNative(this, "GitHub", {
          url: `https://${host}`,
          clientIds: ["sts.amazonaws.com"],
        }).oidcProviderArn;

    const P = c.githubSubPrefix;
    // job_workflow_ref names the repository literally (owner/repo); no wildcard before the path.
    const wf = (ref: string) => `job_workflow_ref:${c.githubRepo}/${DEPLOY_WORKFLOW}@${ref}`;
    const principal = (subjects: string[]) =>
      new iam.WebIdentityPrincipal(providerArn, {
        StringEquals: { [`${host}:aud`]: "sts.amazonaws.com" },
        StringLike: { [`${host}:sub`]: subjects },
      });

    // Reads shared by every role: discovery, readiness, CloudFormation state and drift.
    const reads = [
      new iam.PolicyStatement({
        sid: "DiscoverEncoreBuckets",
        actions: ["s3:ListAllMyBuckets", "s3:GetBucketLocation", "s3:GetBucketTagging"],
        resources: ["*"],
      }),
      new iam.PolicyStatement({
        sid: "ReadPinsAndRecords",
        actions: ["ssm:GetParameter"],
        resources: [`arn:aws:ssm:*:${this.account}:parameter/academorix/infra/*`],
      }),
      new iam.PolicyStatement({
        sid: "SecretMetadataOnly",
        actions: ["secretsmanager:DescribeSecret", "secretsmanager:ListSecretVersionIds"],
        resources: [`arn:aws:secretsmanager:*:${this.account}:secret:academorix/*`],
      }),
      // The registry gate (scripts/ci-context.sh → secrets-ready.sh, in the UAE region) lists the Docker
      // Hub credential's version ids; ECR requires its `ecr-pullthroughcache/` name. Metadata only: the
      // two actions below on that one secret, never its value.
      new iam.PolicyStatement({
        sid: "DockerHubCredentialMetadata",
        actions: ["secretsmanager:DescribeSecret", "secretsmanager:ListSecretVersionIds"],
        resources: dockerHubCredentialArns(this.account),
      }),
      new iam.PolicyStatement({
        sid: "CloudFormationReadAndDrift",
        actions: [
          "cloudformation:DescribeStacks",
          "cloudformation:DescribeStackEvents",
          "cloudformation:DescribeStackResource",
          "cloudformation:DescribeStackResources",
          "cloudformation:DescribeStackResourceDrifts",
          "cloudformation:DescribeStackDriftDetectionStatus",
          "cloudformation:DetectStackDrift",
          "cloudformation:DetectStackResourceDrift",
          "cloudformation:GetTemplate",
          "cloudformation:GetTemplateSummary",
          "cloudformation:ListStackResources",
          "cloudformation:ListStacks",
        ],
        resources: ["*"],
      }),
    ];

    // Plan: what `cdk diff` (falls back to these credentials) and drift detection need. Drift
    // detection reads each resource with the caller's own permissions: describe/get on the resource
    // types these stacks use, bucket CONFIG only (never s3:GetObject), secret metadata only.
    const plan = new iam.Role(this, "Plan", {
      roleName: roleNames.plan,
      maxSessionDuration: Duration.hours(1),
      description: `GitHub Actions (${c.githubRepo}): pull-request diffs and nightly drift; read-only`,
      // Only this workflow file (ACA-2148): never the subject without job_workflow_ref, which any
      // workflow of the repository could present. Diffs and drift need the sub customisation (runbook §3).
      assumedBy: principal([
        `${P}:pull_request:${wf("refs/pull/*/merge")}`,
        `${P}:ref:refs/heads/main:${wf("refs/heads/main")}`,
      ]),
    });
    for (const s of reads) plan.addToPolicy(s);
    plan.addToPolicy(
      new iam.PolicyStatement({
        sid: "DriftDescribes",
        actions: [
          "ec2:Describe*",
          "rds:Describe*",
          "elasticache:Describe*",
          "elasticfilesystem:Describe*",
          "logs:Describe*",
          "logs:ListTagsForResource",
          "sns:GetTopicAttributes",
          "sns:GetSubscriptionAttributes",
          "sns:ListTagsForResource",
          "events:DescribeRule",
          "events:ListTargetsByRule",
          "events:ListTagsForResource",
          "iam:Get*",
          "iam:List*",
          "kms:DescribeKey",
          "kms:GetKeyPolicy",
          "kms:GetKeyRotationStatus",
          "kms:ListAliases",
          "kms:ListResourceTags",
          "guardduty:Get*",
          "guardduty:List*",
          "cloudtrail:DescribeTrails",
          "cloudtrail:GetTrail",
          "cloudtrail:GetTrailStatus",
          "cloudtrail:GetEventSelectors",
          "cloudtrail:ListTags",
          "config:Describe*",
          "access-analyzer:GetAnalyzer",
          "access-analyzer:ListAnalyzers",
          "budgets:ViewBudget",
          "backup:Get*",
          "backup:List*",
          "backup:Describe*",
          "servicediscovery:Get*",
          "servicediscovery:List*",
          "cloudwatch:DescribeAlarms",
          "ssm:DescribeParameters",
          "application-autoscaling:Describe*",
          "s3:GetBucketPolicy",
          "s3:GetBucketPolicyStatus",
          "s3:GetBucketAcl",
          "s3:GetBucketVersioning",
          "s3:GetBucketLogging",
          "s3:GetBucketNotification",
          "s3:GetBucketOwnershipControls",
          "s3:GetBucketPublicAccessBlock",
          "s3:GetEncryptionConfiguration",
          "s3:GetLifecycleConfiguration",
          "s3:GetBucketCORS",
          "s3:GetBucketWebsite",
          "s3:GetReplicationConfiguration",
          "s3:GetAccelerateConfiguration",
          "s3:GetBucketObjectLockConfiguration",
          "s3:GetIntelligentTieringConfiguration",
          "s3:GetMetricsConfiguration",
          "s3:GetAnalyticsConfiguration",
          "s3:GetInventoryConfiguration",
        ],
        resources: ["*"],
      }),
    );
    // ECS: our clusters and services only. Encore runs in this account too; its task definitions
    // (environment, image, roles) are none of the plan role's business, so no DescribeTaskDefinition
    // and no account-wide ECS reads (drift reports our task definitions as NOT_CHECKED instead).
    plan.addToPolicy(
      new iam.PolicyStatement({
        sid: "OurEcsOnly",
        actions: ["ecs:DescribeClusters", "ecs:DescribeServices", "ecs:ListServices"],
        resources: [
          `arn:aws:ecs:*:${this.account}:cluster/academorix-*`,
          `arn:aws:ecs:*:${this.account}:service/academorix-*/*`,
        ],
      }),
    );
    // Belt and braces: the plan role can never read data or secret values, whatever else is attached.
    plan.addToPolicy(
      new iam.PolicyStatement({
        sid: "NeverData",
        effect: iam.Effect.DENY,
        actions: [
          "s3:GetObject*",
          "secretsmanager:GetSecretValue",
          "ssm:GetParameters*",
          "kms:Decrypt",
          "rds-data:*",
          "ecs:ExecuteCommand",
          "ecs:DescribeTaskDefinition",
          "ec2:DescribeLaunchTemplateVersions", // may hold user data
          "ec2:DescribeInstanceAttribute", // user data
          "sts:AssumeRole",
        ],
        resources: ["*"],
      }),
    );
    void new CfnOutput(this, "PlanRoleArn", { value: plan.roleArn });

    for (const env of ["staging", "production"] as const) {
      const role = new iam.Role(this, `Deploy-${env}`, {
        roleName: roleNames.deploy(env),
        maxSessionDuration: Duration.hours(2),
        description: `GitHub Actions (${c.githubRepo}, environment ${env}): infra-platform deploys`,
        assumedBy: principal([`${P}:environment:${env}:${wf("refs/heads/main")}`]),
      });
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "UseTheCdkBootstrapRoles",
          actions: ["sts:AssumeRole", "sts:TagSession"],
          // Only the two roles a deploy needs. Not the lookup role: it is ReadOnlyAccess (it could
          // read SSE-S3 objects, which the NeverData deny below forbids this role itself), and the
          // app does no context lookups; `cdk diff` falls back to this role's own CloudFormation
          // reads. Not the image-publishing role either: there are no Docker image assets.
          resources: DEPLOY_REGIONS.flatMap((region) =>
            CDK_ASSUMABLE_ROLES.map(
              (kind) =>
                `arn:aws:iam::${this.account}:role/cdk-hnb659fds-${kind}-${this.account}-${region}`,
            ),
          ),
        }),
      );
      for (const s of reads) role.addToPolicy(s);
      // `restart` (workflow input): roll the tasks so they read a rotated secret. Our clusters only.
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "RestartOurServices",
          actions: ["ecs:UpdateService", "ecs:DescribeServices"],
          resources: [`arn:aws:ecs:*:${this.account}:service/academorix-*/*`],
        }),
      );
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "NeverData",
          effect: iam.Effect.DENY,
          actions: ["s3:GetObject*", "secretsmanager:GetSecretValue", "kms:Decrypt", "rds-data:*"],
          resources: ["*"],
        }),
      );
      void new CfnOutput(this, `DeployRoleArn-${env}`, { value: role.roleArn });
    }
  }
}
