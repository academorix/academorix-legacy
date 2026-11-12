import { App } from "aws-cdk-lib";

import { ciConfigFromContext, configFromContext } from "../src/config.ts";
import { BUDGET_REGION, VideoBudgetStack } from "../src/budget-stack.ts";
import { VideoCiStack } from "../src/ci-stack.ts";
import { VideoWorkerStack } from "../src/worker-stack.ts";

/*
 * The CDK app (ADR 0043). Two stacks, selected by name:
 *
 *   AcademorixVideoCi                 GitHub OIDC roles; the owner deploys it once by hand.
 *   AcademorixVideoWorker-<stage>     the GPU worker; CI deploys it (staging on main, production
 *                                     behind the GitHub Environment approval).
 *   AcademorixVideoBudget-<stage>     the AWS Budget, in us-east-1 (Budgets' home region); CI
 *                                     deploys it with the worker stack.
 *
 * `cdk synth|diff|deploy AcademorixVideoWorker-staging -c stage=staging -c imageTag=<sha>
 *  -c encoreServiceRoleArn=<arn> -c budgetEmail=<email>`; every parameter is in src/config.ts.
 * The account comes from the caller's credentials (environment-agnostic stacks); the region from
 * `-c region=` (default me-central-1).
 */

const app = new App();
const ctx = (k: string) => app.node.tryGetContext(k) as unknown;
const only = String(ctx("stack") ?? "worker");

if (only === "ci") {
  const ci = ciConfigFromContext(ctx);
  new VideoCiStack(app, "AcademorixVideoCi", { env: { region: ci.region }, config: ci });
} else {
  const config = configFromContext(ctx);
  new VideoWorkerStack(app, `AcademorixVideoWorker-${config.stage}`, {
    env: { region: config.region },
    config,
    description: `Academorix video analysis worker (${config.stage}, ADR 0043)`,
  });
  new VideoBudgetStack(app, `AcademorixVideoBudget-${config.stage}`, {
    env: { region: BUDGET_REGION },
    config,
    description: `Academorix video worker cost guard (${config.stage}, ADR 0043)`,
  });
}

app.synth();
