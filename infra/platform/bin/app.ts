import { App } from "aws-cdk-lib";

import { buildApp } from "../src/app.ts";

/*
 * The platform CDK app (ADR 0044). Every stack is synthesised on every run; the workflow
 * (.github/workflows/infra-platform.yml) deploys them by name. Parameters are CDK context, listed
 * in src/config.ts; the only required one is `alertEmail`:
 *
 *   pnpm --filter @academorix/infra-platform exec cdk synth -c alertEmail=alerts@example.invalid
 *
 * Agents synth and test only. Deploys happen in CI (OIDC), after the owner's one-time
 * `scripts/bootstrap.sh` (apps/academorix/docs/src/internal/runbooks/infra-platform.md).
 */

const app = new App();
buildApp(app, (k) => app.node.tryGetContext(k) as unknown);
app.synth();
