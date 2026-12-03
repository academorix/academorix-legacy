// Academorix file contract:
// Purpose: entry point of the production-selfhost CDK app (ACA-3137 part B); builds every stack from CDK context and synthesises.
// Boundary: synth only. Agents never deploy, bootstrap or diff against the account (infra/selfhost/RUNBOOK-PROD.md "Apply gate").
// Runtime: node
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../src/app.ts";

/*
 * Synth needs no AWS credentials and makes no AWS call (AZ names are fixed, the AMI is resolved by
 * CloudFormation at deploy time). The account id is context, never a constant in this package:
 *
 *   pnpm --filter @academorix/infra-selfhost exec cdk synth -c account=<KS account id> -c region=<region>
 *
 * The region is required (ACA-3987): without `-c region=` the app refuses to synthesise.
 */
const app = new App();
buildSelfhostApp(app, (k) => app.node.tryGetContext(k) as unknown);
app.synth();
