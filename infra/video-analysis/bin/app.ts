import { App } from "aws-cdk-lib";

import { buildApp } from "../src/app.ts";

/*
 * `cdk synth|diff|deploy AcademorixVideoWorker-<stage>` with the context `scripts/ci-context.sh
 * worker <stage>` prints (stage, region, imageTag, encoreServiceRoleArn); the CI stack with
 * `-c stack=ci` and `scripts/ci-context.sh ci <stages>`. Every parameter is in src/config.ts; the
 * stacks are in src/app.ts.
 */
const app = new App();
buildApp(app, (k) => app.node.tryGetContext(k) as unknown);
app.synth();
