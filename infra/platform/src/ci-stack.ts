import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import { DEPLOY_REGIONS, type PlatformConfig } from "./config.ts";
import { tagAll } from "./constructs/common.ts";

/*
 * GitHub OIDC roles for `.github/workflows/infra-platform.yml` (ADR 0044 §10). No AWS keys exist
 * anywhere. The owner deploys this stack ONCE with admin credentials (`scripts/bootstrap.sh`, which
 * also runs `cdk bootstrap` in the three regions); afterwards CI keeps it up to date like any other
 * stack.
 *
 * - `academorix-infra-plan`: pull requests of this repository and runs on `main` (nightly drift).
 *   Read-only and narrow: CloudFormation reads + drift detection, the describe calls drift needs,
 *   bucket discovery (names, tags, regions; never object reads) and secret METADATA (never a value).
 *   It cannot assume the CDK bootstrap roles, so a pull request can never deploy.
 * - `academorix-infra-deploy-staging` / `-production`: only workflow jobs in the GitHub Environment
 *   `staging` / `production` (production has the owner as required reviewer). They assume the CDK
 *   bootstrap roles in the three regions, plus the same discovery and readiness reads.
 */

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
      assumedBy: principal([
        `repo:${c.githubRepo}:pull_request`,
        `repo:${c.githubRepo}:ref:refs/heads/main`,
      ]),
    });
    for (const s of reads) plan.addToPolicy(s);
    plan.addToPolicy(
      new iam.PolicyStatement({
        sid: "DriftDescribes",
        actions: [
          "ec2:Describe*",
          "ecs:Describe*",
          "ecs:List*",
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
          "sts:AssumeRole",
        ],
        resources: ["*"],
      }),
    );
    new CfnOutput(this, "PlanRoleArn", { value: plan.roleArn });

    for (const env of ["staging", "production"] as const) {
      const role = new iam.Role(this, `Deploy-${env}`, {
        roleName: roleNames.deploy(env),
        maxSessionDuration: Duration.hours(2),
        description: `GitHub Actions (${c.githubRepo}, environment ${env}): infra-platform deploys`,
        assumedBy: principal([`repo:${c.githubRepo}:environment:${env}`]),
      });
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: "UseTheCdkBootstrapRoles",
          actions: ["sts:AssumeRole", "sts:TagSession"],
          resources: DEPLOY_REGIONS.map(
            (region) =>
              `arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${region}`,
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
      new CfnOutput(this, `DeployRoleArn-${env}`, { value: role.roleArn });
    }
  }
}
