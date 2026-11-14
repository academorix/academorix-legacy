import type { App } from "aws-cdk-lib";

import { VideoCiStack } from "./ci-stack.ts";
import { CI_STACK, ciConfigFromContext, configFromContext, names } from "./config.ts";
import { VideoWorkerStack } from "./worker-stack.ts";

/*
 * The CDK app (ADR 0045), built the way infra/platform's `buildApp` is: every stack pinned to the
 * account and a region, the regions' AZ names fixed in context (synth never looks them up, so it
 * needs no AWS credentials), termination protection on. Selected by `-c stack=`:
 *
 *   ci        AcademorixVideoCi                GitHub OIDC roles; the owner deploys it once by hand.
 *   (default) AcademorixVideoWorker-<stage>    the GPU worker; CI deploys it (staging on main,
 *                                              production after the shared approval gate).
 *
 * No budget stack: the platform's AcademorixBudgets holds the video worker's budget
 * (config.ts `PLATFORM_BUDGET`).
 */

export interface VideoStacks {
  worker?: VideoWorkerStack;
  ci?: VideoCiStack;
}

/** Fixed AZ names for a region, recorded so synth never calls AWS (as infra/platform does). */
function fixAzs(app: App, account: string, region: string) {
  const key = `availability-zones:account=${account}:region=${region}`;
  if (app.node.tryGetContext(key) === undefined)
    app.node.setContext(
      key,
      ["a", "b", "c"].map((z) => `${region}${z}`),
    );
}

export function buildApp(app: App, ctx: (key: string) => unknown): VideoStacks {
  if (String(ctx("stack") ?? "worker") === "ci") {
    const config = ciConfigFromContext(ctx);
    return {
      ci: new VideoCiStack(app, CI_STACK, {
        env: { account: config.account, region: config.region },
        config,
        terminationProtection: true,
        description: "Academorix video worker: GitHub OIDC roles for video-worker.yml (ADR 0045)",
      }),
    };
  }
  const config = configFromContext(ctx);
  fixAzs(app, config.account, config.region);
  return {
    worker: new VideoWorkerStack(app, names(config.stage).workerStack, {
      env: { account: config.account, region: config.region },
      config,
      terminationProtection: true,
      description: `Academorix video analysis worker (${config.stage}, ADR 0045)`,
    }),
  };
}
