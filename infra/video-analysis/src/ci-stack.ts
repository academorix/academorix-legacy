import { CfnOutput, Duration, Stack, Tags, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

import { BUDGET_REGION } from "./budget-stack.ts";
import { names, VIDEO_WORKFLOW, type CiStackConfig, type StageName } from "./config.ts";

/*
 * GitHub OIDC for the video worker's CI (ADR 0043): no long-lived AWS keys anywhere. Deployed
 * ONCE per account by the owner from their own machine (`cdk deploy AcademorixVideoCi -c stack=ci
 * -c stages=<stage> -c githubOidcProviderArn=<arn>`), after the platform bootstrap
 * (infra/platform, docs/runbooks/infra-platform.md §2); from then on
 * `.github/workflows/video-worker.yml` uses these roles.
 *
 * Under the platform bootstrap every role in the account carries `academorix-cdk-boundary`
 * (cdk.json `@aws-cdk/core:permissionsBoundary`), roles are named `Academorix*` / `academorix-*`,
 * policies are inline only, and the CDK execution role is bounded (no keys, no foreign secrets,
 * no unbounded role created, passed or assumed). Within that, per stage listed in `-c stages=` (and
 * only those, so an account that runs only production never gets a staging role):
 *
 * - `academorix-video-ci-<stage>` trusts exactly one OIDC subject: this repository's immutable
 *   subject, the GitHub Environment `<stage>` and `job_workflow_ref` = video-worker.yml on `main`
 *   (`repo:<owner>@<id>/<repo>@<id>:environment:<stage>:job_workflow_ref:<owner>/<repo>/.github/workflows/video-worker.yml@refs/heads/main`).
 *   No other workflow file, branch, fork or Environment can use it.
 * - It may assume ONLY the CDK `deploy-role` and `file-publishing-role` of the GPU region and
 *   us-east-1 (the budget stack). Never `cdk-hnb659fds-*`: not the lookup role (ReadOnlyAccess on
 *   the whole account) and not the image-publishing role (any ECR repository).
 * - `cdk diff` reads the deployed templates with the role's own credentials: CloudFormation reads
 *   on its stage's two stacks only.
 * - It pushes the worker image straight to its own ECR repository (no image-publishing role);
 *   production may also read the staging repository, to promote the digest staging built.
 */

/** The CDK bootstrap roles a deploy assumes (the platform boundary allows exactly these). */
export const CDK_ASSUMABLE_ROLES = ["deploy-role", "file-publishing-role"] as const;

export interface CiStackProps extends StackProps {
  config: CiStackConfig;
}

/** The one OIDC subject a stage's CI role trusts. */
export const ciSubject = (
  c: Pick<CiStackConfig, "githubRepo" | "githubSubPrefix">,
  stage: StageName,
) =>
  `${c.githubSubPrefix}:environment:${stage}:job_workflow_ref:${c.githubRepo}/${VIDEO_WORKFLOW}@refs/heads/main`;

export class VideoCiStack extends Stack {
  readonly roles: Partial<Record<StageName, iam.Role>> = {};

  constructor(scope: Construct, id: string, props: CiStackProps) {
    super(scope, id, props);
    const c = props.config;
    if (!c.stages.length) throw new Error("the CI stack needs at least one stage");
    Tags.of(this).add("app", "academorix");
    Tags.of(this).add("component", "video-worker-ci");
    Tags.of(this).add("managed-by", "cdk");

    const host = "token.actions.githubusercontent.com";
    // One provider per URL per account: the platform stack creates it first and this stack takes its
    // ARN (runbook step 5). Otherwise a native resource (no custom-resource Lambda).
    const providerArn =
      c.githubOidcProviderArn ??
      new iam.OidcProviderNative(this, "GitHub", {
        url: `https://${host}`,
        clientIds: ["sts.amazonaws.com"],
      }).oidcProviderArn;

    const account = this.account;
    const regions = [...new Set([c.region, BUDGET_REGION])];

    for (const stage of c.stages) {
      const n = names(stage);
      const r = new iam.Role(this, `Ci-${stage}`, {
        roleName: n.ciRole,
        maxSessionDuration: Duration.hours(1),
        description: `GitHub Actions (${c.githubRepo}, ${VIDEO_WORKFLOW} on main, environment ${stage})`,
        assumedBy: new iam.WebIdentityPrincipal(providerArn, {
          StringEquals: {
            [`${host}:aud`]: "sts.amazonaws.com",
            [`${host}:sub`]: ciSubject(c, stage),
          },
        }),
      });
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "UseTheCdkDeployAndFilePublishingRoles",
          actions: ["sts:AssumeRole", "sts:TagSession"],
          resources: regions.flatMap((region) =>
            CDK_ASSUMABLE_ROLES.map(
              (kind) => `arn:aws:iam::${account}:role/cdk-hnb659fds-${kind}-${account}-${region}`,
            ),
          ),
        }),
      );
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "ReadTheStageStacksForDiff",
          actions: [
            "cloudformation:DescribeStacks",
            "cloudformation:DescribeStackEvents",
            "cloudformation:DescribeStackResources",
            "cloudformation:ListStackResources",
            "cloudformation:GetTemplate",
            "cloudformation:GetTemplateSummary",
          ],
          resources: regions.flatMap((region) =>
            [n.workerStack, n.budgetStack].map(
              (s) => `arn:aws:cloudformation:${region}:${account}:stack/${s}/*`,
            ),
          ),
        }),
      );
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "BootstrapVersion",
          actions: ["ssm:GetParameter"],
          resources: regions.map(
            (region) =>
              `arn:aws:ssm:${region}:${account}:parameter/cdk-bootstrap/hnb659fds/version`,
          ),
        }),
      );
      r.addToPolicy(
        new iam.PolicyStatement({
          sid: "EcrLogin",
          // GetAuthorizationToken has no resource-level permissions.
          actions: ["ecr:GetAuthorizationToken"],
          resources: ["*"],
        }),
      );
      const repoArn = (name: string) => `arn:aws:ecr:${c.region}:${account}:repository/${name}`;
      const own = repoArn(n.repository);
      // Production promotes the image staging already built and scanned (same digest): it may
      // read the staging repository, and write only its own.
      const readable = stage === "production" ? [own, repoArn(names("staging").repository)] : [own];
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
      this.roles[stage] = r;
      new CfnOutput(this, `CiRoleArn-${stage}`, { value: r.roleArn });
    }
  }
}
