// Academorix file contract:
// Purpose: builds every production-selfhost stack (data, pub/sub chunks, app, monitor) in the region given in context (`-c region=`, required, no default (ACA-3987); GCC only, or an interim EU region, eu-south-1 Milan first or eu-west-3 Paris as fallback, with `-c interimEu=true`, which warns loudly on stderr and on every stack, naming the region) for the account given in context (ACA-3137 part B). At the move back, `-c euTeardown=true -c moveBack=true` (interim EU only) synthesises the EU stacks for deletion (src/teardown.ts).
// Boundary: synth only; the AZ names are recorded in context so synth makes no AWS call. Every role and user carries the permissions boundary academorix-selfhost-boundary.
// Runtime: node (CDK synth)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import { Annotations, type App, type Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";

import { SelfhostAppStack } from "./app-stack.ts";
import {
  configFromContext,
  interimEuWarning,
  isInterimRegion,
  REGION_AZ_SUFFIXES,
  SELFHOST_BOUNDARY,
  stackIds,
  type SelfhostConfig,
} from "./config.ts";
import { SelfhostDataStack } from "./data-stack.ts";
import { SelfhostMonitorStack } from "./monitor-stack.ts";
import { packGroups, SelfhostPubsubStack, type TopicGroup } from "./pubsub-stack.ts";
import { loadEncoreResources, type EncoreResources } from "./resources.ts";
import { applyEuTeardown, euTeardownWarning } from "./teardown.ts";

/** Every stack the app builds. */
export interface SelfhostStacks {
  config: SelfhostConfig;
  resources: EncoreResources;
  data: SelfhostDataStack;
  pubsub: SelfhostPubsubStack[];
  app: SelfhostAppStack;
  monitor: SelfhostMonitorStack;
  all: Stack[];
}

/** The id of the CDK warning every stack of an interim EU synth carries. */
export const INTERIM_EU_ANNOTATION_ID = "@academorix/selfhost:interim-eu-residency-gap";

/** Writes the interim EU warning to stderr, framed so it cannot be missed in a synth or deploy log. */
const stderrWarn = (message: string) => {
  const bar = "!".repeat(100);
  process.stderr.write(`\n${bar}\nWARNING: ${message}\n${bar}\n\n`);
};

/**
 * Builds the stacks.
 * @param app - the CDK app.
 * @param ctx - context reader (`-c key=value`).
 * @param warn - where the interim EU warning goes besides the stack annotations (default stderr).
 */
export function buildSelfhostApp(
  app: App,
  ctx: (key: string) => unknown,
  warn: (message: string) => void = stderrWarn,
): SelfhostStacks {
  const config = configFromContext(ctx);
  const resources = loadEncoreResources();
  const { region } = config;
  const interimWarning = isInterimRegion(region) ? interimEuWarning(region) : undefined;
  const interim = interimWarning !== undefined;
  if (interimWarning !== undefined) warn(interimWarning);
  const azKey = `availability-zones:account=${config.account}:region=${region}`;
  if (app.node.tryGetContext(azKey) === undefined)
    app.node.setContext(
      azKey,
      REGION_AZ_SUFFIXES[region].map((s) => `${region}${s}`),
    );
  const env = { account: config.account, region };

  const data = new SelfhostDataStack(app, stackIds.data, {
    env,
    config,
    resources,
    terminationProtection: true,
    description: interim
      ? `Academorix production-selfhost (Plan B, ACA-3137): VPC, RDS, caches, buckets, keys. Holds personal data: ${region} only. Interim EU hosting (${region}) under the owner-signed interim package (FIG-88, 3 Dec).`
      : `Academorix production-selfhost (Plan B, ACA-3137): VPC, RDS, caches, buckets, keys. Holds personal data: ${region} only.`,
  });

  const groups: TopicGroup[] = resources.topics.map((topic) => ({
    topic,
    subscriptions: resources.subscriptions.filter((s) => s.topic === topic.name),
  }));
  const pubsub = packGroups(groups, config.pubsubStackBudget).map(
    (chunk, i) =>
      new SelfhostPubsubStack(app, stackIds.pubsub(i + 1), {
        env,
        groups: chunk,
        messagingKey: data.messagingKey,
        terminationProtection: true,
        description: `Academorix production-selfhost (ACA-3137): Encore Pub/Sub as SNS + SQS, part ${i + 1}`,
      }),
  );

  const host = new SelfhostAppStack(app, stackIds.app, {
    env,
    config,
    resources,
    data,
    description:
      "Academorix production-selfhost (ACA-3137): ECR repository and the EC2 host (private subnet, Cloudflare Tunnel only).",
  });

  const monitor = new SelfhostMonitorStack(app, stackIds.monitor, {
    env,
    config,
    resources,
    data,
    app: host,
    description:
      "Academorix production-selfhost (ACA-3137): alarm topic, RDS / cache / host alarms, RDS events, Better Stack forwarding.",
  });

  // Every role and user the stacks create carries the selfhost boundary (IAM ruling, CTO 2 Dec);
  // the boundary itself requires it on iam:CreateRole, so a role without it fails at deploy.
  const all: Stack[] = [data, ...pubsub, host, monitor];
  for (const stack of all)
    iam.PermissionsBoundary.of(stack).apply(
      iam.ManagedPolicy.fromManagedPolicyName(stack, "SelfhostBoundary", SELFHOST_BOUNDARY),
    );
  // An interim EU region is outside the GCC residency rule: every stack says so, naming the region
  // (the CDK CLI prints each warning at synth and deploy; `--strict` turns them into errors).
  if (interimWarning !== undefined)
    for (const stack of all)
      Annotations.of(stack).addWarningV2(INTERIM_EU_ANNOTATION_ID, interimWarning);
  // The move-back teardown (`-c euTeardown=true -c moveBack=true`, interim EU only; config.ts
  // refuses it anywhere else): protections and RETAIN / SNAPSHOT off on every stack.
  if (config.euTeardown) {
    const teardownWarning = euTeardownWarning(region);
    warn(teardownWarning);
    applyEuTeardown(all, teardownWarning);
  }

  return {
    config,
    resources,
    data,
    pubsub,
    app: host,
    monitor,
    all,
  };
}
