import type { App, Stack } from "aws-cdk-lib";

import { BedrockAccessStack } from "./bedrock-access-stack.ts";
import { BudgetsStack } from "./budgets-stack.ts";
import { CiCacheStack } from "./ci-cache-stack.ts";
import { CiStack } from "./ci-stack.ts";
import {
  BUDGETS_REGION,
  configFromContext,
  STAGES,
  STATUS_REGION,
  stackIds,
  UAE_REGION,
  type PlatformConfig,
} from "./config.ts";
import { LogForwardingStack } from "./log-forwarding-stack.ts";
import { OpsAppsStack } from "./ops-apps-stack.ts";
import { RegistryStack } from "./registry-stack.ts";
import { OpsDataStack } from "./ops-data-stack.ts";
import { SecurityStack } from "./security-stack.ts";
import { StatusStack } from "./status-stack.ts";
import { UploadScanStack } from "./upload-scan-stack.ts";

export interface PlatformStacks {
  config: PlatformConfig;
  ci: CiStack;
  security: SecurityStack;
  budgets: BudgetsStack;
  bedrock: BedrockAccessStack;
  status: StatusStack;
  ciCache: CiCacheStack;
  registry: RegistryStack;
  uploadScan: Record<string, UploadScanStack>;
  /** Only the stages whose log forwarding is configured (none by default). */
  logForwarding: Record<string, LogForwardingStack>;
  opsData: Record<string, OpsDataStack>;
  opsApps: Record<string, OpsAppsStack>;
  all: Stack[];
}

/** Every stack, each pinned to the KS account and its region. */
export function buildApp(app: App, ctx: (key: string) => unknown): PlatformStacks {
  const config = configFromContext(ctx);
  // The regions' AZ names are fixed facts; recorded here so synth never looks them up (no AWS call).
  for (const region of [UAE_REGION, STATUS_REGION]) {
    const key = `availability-zones:account=${config.account}:region=${region}`;
    if (app.node.tryGetContext(key) === undefined)
      app.node.setContext(
        key,
        ["a", "b", "c"].map((z) => `${region}${z}`),
      );
  }
  const env = (region: string) => ({ account: config.account, region });
  const terminationProtection = true;

  const ci = new CiStack(app, stackIds.ci, {
    env: env(UAE_REGION),
    config,
    terminationProtection,
    description: "Academorix infra: GitHub OIDC roles for infra-platform.yml (ADR 0044)",
  });
  const security = new SecurityStack(app, stackIds.security, {
    env: env(UAE_REGION),
    config,
    terminationProtection,
    description: "Academorix infra: account security baseline in the UAE region (ADR 0044)",
  });
  const budgets = new BudgetsStack(app, stackIds.budgets, {
    env: env(BUDGETS_REGION),
    config,
    description: "Academorix infra: AWS Budgets (us-east-1; no data) (ADR 0044)",
  });
  const bedrock = new BedrockAccessStack(app, stackIds.bedrock, {
    env: env(UAE_REGION),
    description: "Academorix infra: IAM user for the long-term Bedrock API key (ADR 0044)",
  });
  const status = new StatusStack(app, stackIds.status, {
    env: env(STATUS_REGION),
    config,
    description:
      "Academorix infra: Gatus status page (eu-west-1, outside the UAE; no personal data) (ADR 0044)",
  });
  const ciCache = new CiCacheStack(app, stackIds.ciCache, {
    env: env(UAE_REGION),
    config,
    description:
      "Academorix infra: Turborepo remote cache for CI (build artifacts only) (ADR 0044)",
  });

  const registry = new RegistryStack(app, stackIds.registry, {
    env: env(UAE_REGION),
    config,
    description: "Academorix infra: ECR pull-through cache for Docker Hub (ADR 0044)",
  });

  const uploadScan: Record<string, UploadScanStack> = {};
  const logForwarding: Record<string, LogForwardingStack> = {};
  const opsData: Record<string, OpsDataStack> = {};
  const opsApps: Record<string, OpsAppsStack> = {};
  for (const stage of STAGES) {
    const prod = stage === "production";
    uploadScan[stage] = new UploadScanStack(app, stackIds.uploadScan(stage), {
      env: env(UAE_REGION),
      stage,
      config: config.uploadScan[stage],
      terminationProtection: prod,
      description: `Academorix infra: upload malware scanning for Encore ${stage} (ADR 0044, ADR 0004)`,
    });
    const forwarding = config.logForwarding[stage];
    if (forwarding)
      logForwarding[stage] = new LogForwardingStack(app, stackIds.logForwarding(stage), {
        env: env(UAE_REGION),
        stage,
        config: forwarding,
        terminationProtection: prod,
        description: `Academorix infra: Encore ${stage} logs to Better Stack (ACA-2954)`,
      });
    const data = new OpsDataStack(app, stackIds.opsData(stage), {
      env: env(UAE_REGION),
      config: config.ops[stage],
      terminationProtection: prod,
      description: `Academorix infra: ops apps data (${stage}) — VPC, PostgreSQL, Valkey, buckets, secrets, backups (ADR 0044)`,
    });
    opsData[stage] = data;
    opsApps[stage] = new OpsAppsStack(app, stackIds.opsApps(stage), {
      env: env(UAE_REGION),
      config: config.ops[stage],
      data,
      description: `Academorix infra: ops apps (${stage}) — Chatwoot, Twenty, GlitchTip on Fargate behind a Cloudflare Tunnel (ADR 0044)`,
    });
  }

  return {
    config,
    ci,
    security,
    budgets,
    bedrock,
    status,
    ciCache,
    registry,
    uploadScan,
    logForwarding,
    opsData,
    opsApps,
    all: [
      registry,
      ci,
      security,
      budgets,
      bedrock,
      status,
      ciCache,
      ...Object.values(uploadScan),
      ...Object.values(logForwarding),
      ...Object.values(opsData),
      ...Object.values(opsApps),
    ],
  };
}
