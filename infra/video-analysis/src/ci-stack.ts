import { CfnOutput, Duration, Stack, Tags, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import type { CiStackConfig } from "./config.ts";

/*
 * GitHub OIDC for the video worker's CI (ADR 0043): no long-lived AWS keys anywhere. Deployed
 * ONCE by the owner from their own machine (`cdk deploy AcademorixVideoCi`), after `cdk
 * bootstrap`; from then on `.github/workflows/video-worker.yml` assumes these roles.
 *
 * - `academorix-video-ci-staging`: only workflow runs in the GitHub Environment `staging` of this
 *   repository (`repo:<owner>/<repo>:environment:staging`).
 * - `academorix-video-ci-production`: only runs in the Environment `production`, which has the
 *   owner as required reviewer — the same approval gate backend.yml uses.
 *
 * Each role may assume the CDK bootstrap roles of this account and region (deploy, publish, look
 * up: what `cdk diff` / `cdk deploy` need) and push to its own environment's worker repository in
 * ECR. Nothing else.
 */

export interface CiStackProps extends StackProps {
  config: CiStackConfig;
}

export class VideoCiStack extends Stack {
  readonly roles: Record<"staging" | "production", iam.Role>;

  constructor(scope: Construct, id: string, props: CiStackProps) {
    super(scope, id, props);
    const c = props.config;
    Tags.of(this).add("app", "academorix");
    Tags.of(this).add("component", "video-worker-ci");
    Tags.of(this).add("managed-by", "cdk");

    const host = "token.actions.githubusercontent.com";
    const provider = c.githubOidcProviderArn
      ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
          this,
          "GitHub",
          c.githubOidcProviderArn,
        )
      : new iam.OpenIdConnectProvider(this, "GitHub", {
          url: `https://${host}`,
          clientIds: ["sts.amazonaws.com"],
        });

    const role = (stage: "staging" | "production") => {
      const r = new iam.Role(this, `Ci-${stage}`, {
        roleName: `academorix-video-ci-${stage}`,
        maxSessionDuration: Duration.hours(1),
        description: `GitHub Actions (${c.githubRepo}, environment ${stage}): video worker deploys`,
        assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
          StringEquals: {
            [`${host}:aud`]: "sts.amazonaws.com",
            [`${host}:sub`]: `repo:${c.githubRepo}:environment:${stage}`,
          },
        }),
      });
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "UseTheCdkBootstrapRoles",
          actions: ["sts:AssumeRole"],
          // The GPU region, and us-east-1 for the budget stack (AWS Budgets' home region).
          resources: [...new Set([c.region, "us-east-1"])].map(
            (region) =>
              `arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${region}`,
          ),
        }),
      );
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "EcrLogin",
          actions: ["ecr:GetAuthorizationToken"],
          resources: ["*"],
        }),
      );
      const repoArn = (name: string) =>
        `arn:aws:ecr:${c.region}:${this.account}:repository/${name}`;
      const own = repoArn(`academorix-video-worker-${stage}`);
      // Production promotes the image staging already built and scanned (same digest): it may
      // read the staging repository, and write only its own.
      const readable =
        stage === "production" ? [own, repoArn("academorix-video-worker-staging")] : [own];
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "PullWorkerImages",
          actions: [
            "ecr:BatchCheckLayerAvailability",
            "ecr:BatchGetImage",
            "ecr:GetDownloadUrlForLayer",
            "ecr:DescribeImages",
            "ecr:DescribeImageScanFindings",
          ],
          resources: readable,
        }),
      );
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "PushTheWorkerImage",
          actions: [
            "ecr:InitiateLayerUpload",
            "ecr:UploadLayerPart",
            "ecr:CompleteLayerUpload",
            "ecr:PutImage",
          ],
          resources: [own],
        }),
      );
      new CfnOutput(this, `CiRoleArn-${stage}`, { value: r.roleArn });
      return r;
    };
    this.roles = { staging: role("staging"), production: role("production") };
  }
}
