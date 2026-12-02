/*
 * Parameters for the platform CDK app (ADR 0044). Everything the owner or CI may change is read
 * from CDK context (`-c name=value`) here; nothing secret lives in this package. The alert email is
 * passed at deploy time (CI reads it from Infisical `/ci`), never committed.
 *
 * Names are a contract: the workflow (`.github/workflows/infra-platform.yml`), the runbook
 * (`apps/academorix/docs/src/internal/runbooks/infra-platform.md`) and the app (`services/platform/files/src/modules/files/actions/scan.action.ts`) use them.
 * Change them together.
 */

export type StageName = "staging" | "production";
export const STAGES: readonly StageName[] = ["staging", "production"];

/** The KS AWS account (owner decision); stacks are pinned to it so a wrong profile can't deploy. */
export const DEFAULT_ACCOUNT = "393764321955";

/** Regions (ADR 0044 §1). Personal data only ever in UAE_REGION. */
export const UAE_REGION = "me-central-1";
/** Outside the UAE on purpose so the status page survives a regional outage; it holds no data. */
export const STATUS_REGION = "eu-west-1";
/** AWS Budgets' home region (`AWS::Budgets::Budget` is not in me-central-1's CloudFormation). */
export const BUDGETS_REGION = "us-east-1";
/** The only region the Bedrock user may call (owner decision: eu-north-1, Stockholm). */
export const BEDROCK_REGION = "eu-north-1";
export const BEDROCK_MODEL_ID = "zai.glm-5";
/**
 * Every model the app may run there (ACA-2616: the model tiers' offers in eu-north-1, the list in
 * packages/academorix/api/src/core/platform/bedrock-offers.ts `BEDROCK_OFFERS`; change them together). gpt-oss-20b
 * is on the fast tier's allow-list but has no offer (no confirmed price), so it is not here.
 */
export const BEDROCK_MODEL_IDS = [
  BEDROCK_MODEL_ID,
  "moonshotai.kimi-k2.5",
  "zai.glm-4.7-flash",
  "minimax.minimax-m2.5",
] as const;

/**
 * The GitHub OIDC `sub` prefix of this repository. The repository uses GitHub's IMMUTABLE subject
 * (owner and repository ids, so a renamed or re-created repository can't inherit the trust):
 * `gh api repos/academorix/academorix-legacy/actions/oidc/customization/sub` → sub_claim_prefix.
 */
export const DEFAULT_GITHUB_SUB_PREFIX = "repo:academorix@298895523/academorix-legacy@1394036842";
/** The only workflow whose jobs may deploy (the deploy roles' trust pins its job_workflow_ref). */
export const DEPLOY_WORKFLOW = ".github/workflows/infra-platform.yml";

/** Every region the app deploys into (CI bootstraps exactly these). */
export const DEPLOY_REGIONS = [UAE_REGION, STATUS_REGION, BUDGETS_REGION] as const;

/** The Encore environment a stage maps to (`SCAN_BUCKET_BY_ENV_NAME` in services/platform/files/src/modules/files/actions/scan.action.ts). */
export const ENCORE_ENV: Record<StageName, string> = {
  staging: "staging-aws",
  production: "production-aws",
};

/**
 * Encore buckets that receive user uploads and so need GuardDuty Malware Protection, by their
 * logical name in `services/` (`new Bucket("<name>", …)`). Every Encore bucket must be listed in
 * exactly one of these two lists; a test greps `services/` and fails on an unclassified bucket.
 */
export const ENCORE_UPLOAD_BUCKETS = ["care-files"] as const;
/** Encore buckets that never take a user's bytes directly (system-generated or copied after a clean verdict). */
export const ENCORE_NON_UPLOAD_BUCKETS = [
  "account-exports", // written by the export job from data already in the database
  "brand-assets", // a logo is copied here only after its care-files original scanned clean
] as const;

export const TAGS = {
  app: "academorix",
  managedBy: "cdk",
} as const;

/** Stack ids; the workflow deploys them by these names. */
export const stackIds = {
  ci: "AcademorixInfraCi",
  security: "AcademorixSecurity",
  budgets: "AcademorixBudgets",
  bedrock: "AcademorixBedrockAccess",
  status: "AcademorixStatus",
  ciCache: "AcademorixCiCache",
  registry: "AcademorixRegistry",
  uploadScan: (s: StageName) => `AcademorixUploadScan-${s}`,
  logForwarding: (s: StageName) => `AcademorixLogForwarding-${s}`,
  opsData: (s: StageName) => `AcademorixOpsData-${s}`,
  opsApps: (s: StageName) => `AcademorixOpsApps-${s}`,
} as const;

/** Public hostnames (Cloudflare Tunnel public hostnames; the runbook maps each to its service). */
export const hostnames = {
  chatwoot: "support.academorix.com",
  twenty: "crm.academorix.com",
  glitchtip: "errors.academorix.com",
  status: "status.academorix.com",
  /** Read-only cache (pull requests and everyone else). */
  ciCache: "turbo-cache.academorix.com",
  /** Read-write cache: only push jobs on main / integrate/* hold its token (runbook §10). */
  ciCacheWrite: "turbo-cache-write.academorix.com",
  /** Staging ops apps (only when OPS_APPS_STAGING is on). */
  staging: {
    chatwoot: "support-staging.academorix.com",
    twenty: "crm-staging.academorix.com",
    glitchtip: "errors-staging.academorix.com",
  },
} as const;

export const opsHostnames = (stage: StageName) =>
  stage === "production"
    ? { chatwoot: hostnames.chatwoot, twenty: hostnames.twenty, glitchtip: hostnames.glitchtip }
    : hostnames.staging;

/**
 * Secrets Manager names. `ownerFills` entries are created with a random placeholder and must be
 * overwritten by the owner (runbook §4); the workflow checks they have been (a second version
 * exists) before it starts the services that read them. Every other entry is generated by
 * CloudFormation and never output.
 */
export const secretNames = {
  ops: (s: StageName) => {
    const p = `academorix/ops/${s}`;
    return {
      tunnelToken: `${p}/cloudflare-tunnel-token`,
      smtpPassword: `${p}/smtp-password`,
      rdsMaster: `${p}/rds-master`,
      redisAuth: `${p}/redis-auth`,
      chatwootDb: `${p}/chatwoot/db-password`,
      chatwootSecretKeyBase: `${p}/chatwoot/secret-key-base`,
      twentyDb: `${p}/twenty/db-password`,
      twentyEncryptionKey: `${p}/twenty/encryption-key`,
      twentyAppSecret: `${p}/twenty/app-secret`,
      glitchtipDb: `${p}/glitchtip/db-password`,
      glitchtipSecretKey: `${p}/glitchtip/secret-key`,
    };
  },
  status: {
    tunnelToken: "academorix/status/cloudflare-tunnel-token",
    smtpPassword: "academorix/status/smtp-password",
    slackWebhookUrl: "academorix/status/slack-webhook-url",
  },
  /**
   * The SNS endpoint of Better Stack's "Amazon CloudWatch" integration (an HTTPS URL that carries the
   * integration's token, so it is a secret). The alerts topic subscribes it once the owner filled it
   * (ACA-8: AWS alarms go to Better Stack, never to a personal inbox).
   */
  alerts: {
    betterStackCloudWatchUrl: "academorix/alerts/betterstack-cloudwatch-url",
  },
  ciCache: {
    tunnelToken: "academorix/ci-cache/cloudflare-tunnel-token",
    /** TURBO_TOKEN_READ: reads only (the read-only server); pull requests get this one. */
    turboTokenRead: "academorix/ci-cache/turbo-token-read",
    /** TURBO_TOKEN_WRITE: the read-write server; only push jobs on main / integrate/*. */
    turboTokenWrite: "academorix/ci-cache/turbo-token-write",
  },
  /**
   * Docker Hub credentials for the ECR pull-through cache (JSON `{"username","accessToken"}`, a
   * read-only Docker Hub token). ECR requires the `ecr-pullthroughcache/` prefix.
   */
  dockerHub: "ecr-pullthroughcache/docker-hub",
} as const;

/** The secrets the owner fills by hand, per gate (the workflow's readiness check reads this). */
export const ownerFilledSecrets = (s: StageName) => ({
  opsApps: [secretNames.ops(s).tunnelToken, secretNames.ops(s).smtpPassword],
  status: [secretNames.status.tunnelToken, secretNames.status.smtpPassword],
  statusOptional: [secretNames.status.slackWebhookUrl],
  ciCache: [secretNames.ciCache.tunnelToken],
  registry: [secretNames.dockerHub],
  alerts: [secretNames.alerts.betterStackCloudWatchUrl],
});

/**
 * SSM flags the owner sets to "true" once Cloudflare Access protects the apps' admin hosts
 * (runbook §5): the ops apps never start before that (Chatwoot and Twenty give their first admin to
 * whoever arrives first).
 */
export const accessReadyParam = (s: StageName) => `/academorix/infra/${s}/access-ready`;
/**
 * SSM flag the owner sets to "true" after pulling one image through the ECR pull-through cache
 * (runbook §4); only then do the apps switch from Docker Hub to the cache.
 */
export const registryVerifiedParam = "/academorix/infra/registry-verified";
/** SSM parameters bootstrap.sh writes ("false") when an account-wide service already existed. */
export const securityFlagParam = (flag: string) => `/academorix/infra/security/${flag}`;

/** Bucket names this app owns (fixed so the app and the runbook can name them). */
export const bucketNames = {
  /** Must match SCAN_BUCKET_BY_ENV_NAME in services/platform/files/src/modules/files/actions/scan.action.ts. */
  scanStaging: (s: StageName) => `academorix-scan-${s === "production" ? "prod" : "staging"}-aws`,
} as const;

/** The IAM user the files service signs scan-staging calls with (keys made by the owner). */
export const scanUserName = (s: StageName) =>
  `academorix-files-scanner-${s === "production" ? "prod" : "staging"}-aws`;

export const BEDROCK_USER = "academorix-bedrock";

/** The SNS topic every alert in the UAE region goes to (security stack owns it). */
export const ALERTS_TOPIC_NAME = "academorix-infra-alerts";

/** SSM parameter (written by the upload-scan stack) recording which Encore buckets are protected. */
export const protectedBucketsParam = (s: StageName) =>
  `/academorix/infra/${s}/protected-upload-buckets`;
/** SSM parameter the owner may set to pin the Encore bucket names if discovery can't tell (runbook §6). */
export const uploadBucketsPinParam = (s: StageName) =>
  `/academorix/infra/${s}/encore-upload-buckets`;

/**
 * Component tags (cost allocation; the budgets stack filters on them). There is no "video-worker"
 * entry: the AWS GPU video stack (`infra/video-analysis`, ADR 0045) was retired on 27 Nov 2026 and
 * never deployed; Vision runs on GCP.
 */
export const COMPONENTS = [
  "ops-apps",
  "security",
  "upload-scan",
  "status",
  "ci-cache",
  "log-forwarding",
] as const;
export type Component = (typeof COMPONENTS)[number];

// --- context ----------------------------------------------------------------------------------------

type Ctx = (key: string) => unknown;

const str = (ctx: Ctx, key: string): string | undefined => {
  const v = ctx(key);
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

const bool = (ctx: Ctx, key: string, fallback: boolean): boolean => {
  const v = str(ctx, key);
  if (v === undefined) return fallback;
  if (v === "true") return true;
  if (v === "false") return false;
  throw new Error(`${key} must be true or false, not ${v}`);
};

const num = (ctx: Ctx, key: string, fallback: number): number => {
  const v = str(ctx, key);
  const n = v === undefined ? fallback : Number(v);
  if (!Number.isFinite(n)) throw new Error(`${key} must be a number, not ${v}`);
  return n;
};

/**
 * Cost profiles (ADR 0044 "Consequences"). Lean is the default (owner decision 2026-11-13): single-AZ
 * database (PITR + AWS Backup kept), one Valkey node, GlitchTip all-in-one, small workers, one
 * tunnel connector, Container Insights off. Enterprise adds the redundancy back; each item is also
 * its own flag (`ops.<stage>.multiAz` …).
 */
export type Profile = "enterprise" | "lean";

export interface OpsStageConfig {
  stage: StageName;
  /**
   * Start the services: false until the owner has filled the tunnel token and SMTP key AND set the
   * access-ready flag (scripts/ci-context.sh).
   */
  run: boolean;
  multiAz: boolean;
  /** Valkey nodes (2 = a replica with automatic failover). */
  cacheNodes: 1 | 2;
  /** GlitchTip web and worker in one task (`SERVER_ROLE=all_in_one`). */
  glitchtipAllInOne: boolean;
  /** Worker task size: "standard" (2 GB) or "small" (1 GB). */
  workerSize: "standard" | "small";
  /** cloudflared connectors. */
  tunnelReplicas: number;
  containerInsights: boolean;
  /** Pull images through the ECR pull-through cache (Docker Hub credentials filled). */
  useRegistry: boolean;
  natGateways: number;
  rdsInstanceType: string;
  rdsAllocatedGb: number;
  cacheNodeType: string;
  /** Production keeps the database and buckets on stack deletion and refuses database deletion. */
  protectData: boolean;
  logRetentionDays: number;
  vpcCidr: string;
}

export interface UploadScanConfig {
  stage: StageName;
  /** Encore upload bucket names, discovered by `scripts/discover-encore-buckets.sh` at deploy time. */
  uploadBuckets: string[];
}

/**
 * Backend (Encore) log forwarding to a Better Stack logs source (ACA-2954). Off unless every value
 * is given: the Better Stack source token lives in a Secrets Manager entry the owner makes (only
 * its NAME is config here; the value is a `{{resolve:secretsmanager:…}}` reference, never in the
 * template), and the log groups are the ones Encore's AWS environment writes (ADR 0088 Q3).
 */
export interface LogForwardingConfig {
  stage: StageName;
  /** Secrets Manager name holding the Better Stack source token (under `academorix/`). */
  tokenSecretName: string;
  /** The source's Firehose endpoint, `https://<ingesting host>/aws-firehose` (public; no token in it). */
  endpoint: string;
  /** CloudWatch log groups of the Encore environment to forward. */
  logGroups: string[];
  /** Only lines at these levels leave the account (data minimisation; AGENTS.md PII rules). */
  levels: LogLevel[];
}

export const LOG_LEVELS = ["error", "warn", "info"] as const;
export type LogLevel = "error" | "warn" | "info";

export interface PlatformConfig {
  account: string;
  alertEmail: string;
  githubRepo: string;
  /** The OIDC `sub` prefix (immutable form by default). */
  githubSubPrefix: string;
  githubOidcProviderArn?: string;
  profile: Profile;
  ops: Record<StageName, OpsStageConfig>;
  uploadScan: Record<StageName, UploadScanConfig>;
  /** Null (the default) = the stage forwards nothing and has no stack. */
  logForwarding: Record<StageName, LogForwardingConfig | null>;
  /** Each false when the account already had one (bootstrap.sh detects it; one per account / region). */
  security: {
    awsConfig: boolean;
    guardDutyDetector: boolean;
    cloudTrail: boolean;
    accessAnalyzer: boolean;
  };
  status: { run: boolean; slack: boolean };
  /**
   * `betterStack`: the owner filled the Better Stack CloudWatch endpoint, so the alerts topic sends
   * to Better Stack instead of the alert email (ci-context.sh checks the secret, metadata only).
   */
  alerts: { betterStack: boolean };
  ciCache: { run: boolean; cpu: number; memoryMiB: number; useRegistry: boolean };
  /**
   * `rule`: the owner filled the Docker Hub credential, so the pull-through rule and its repository
   * template exist. `ready`: the owner also pulled one image through it and set the verified flag
   * (runbook §4), so the apps pull through the cache.
   */
  registry: { rule: boolean; ready: boolean };
  /** Monthly US$ limits: the whole account, each component tag, and Bedrock usage (not taggable). */
  budgets: { accountUsd: number; componentUsd: Record<Component, number>; bedrockUsd: number };
}

export const DEFAULT_COMPONENT_BUDGET_USD: Record<Component, number> = {
  "ops-apps": 600,
  security: 60,
  "upload-scan": 40,
  status: 40,
  "ci-cache": 40,
  "log-forwarding": 20,
};

const TOKEN_SECRET = /^academorix\/[A-Za-z0-9/_+=.@-]{3,200}$/;
const LOG_GROUP = /^[A-Za-z0-9_/.#-]{1,512}$/;
const FIREHOSE_ENDPOINT = /^https:\/\/[a-z0-9.-]+\/aws-firehose$/;

const S3_BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/** The config from CDK context; throws with the problem (synth stops before anything). */
export function configFromContext(ctx: Ctx): PlatformConfig {
  const alertEmail = str(ctx, "alertEmail");
  if (!alertEmail) throw new Error("missing CDK context: alertEmail (-c alertEmail=…)");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(alertEmail)) throw new Error("alertEmail is not an email");
  const account = str(ctx, "account") ?? DEFAULT_ACCOUNT;
  if (!/^\d{12}$/.test(account)) throw new Error("account must be 12 digits");
  const githubRepo = str(ctx, "githubRepo") ?? "academorix/academorix-legacy";
  if (!/^[\w.-]+\/[\w.-]+$/.test(githubRepo)) throw new Error("githubRepo must be owner/repo");
  const githubSubPrefix = str(ctx, "githubSubPrefix") ?? DEFAULT_GITHUB_SUB_PREFIX;
  if (!/^repo:[^:*]+$/.test(githubSubPrefix))
    throw new Error("githubSubPrefix must look like repo:<owner>/<repo> (no wildcard, no ':')");
  const profile = (str(ctx, "profile") ?? "lean") as Profile;
  if (profile !== "enterprise" && profile !== "lean")
    throw new Error(`profile must be enterprise or lean, not ${profile}`);
  const lean = profile === "lean";
  const registryReady = bool(ctx, "registry.ready", false);
  const githubOidcProviderArn = str(ctx, "githubOidcProviderArn");
  if (
    githubOidcProviderArn &&
    !/^arn:aws:iam::\d{12}:oidc-provider\/.+/.test(githubOidcProviderArn)
  )
    throw new Error("githubOidcProviderArn must be an IAM OIDC provider ARN");

  const ops = (stage: StageName): OpsStageConfig => {
    const prod = stage === "production";
    const c: OpsStageConfig = {
      stage,
      run: bool(ctx, `ops.${stage}.run`, false),
      multiAz: bool(ctx, `ops.${stage}.multiAz`, prod && !lean),
      cacheNodes: num(ctx, `ops.${stage}.cacheNodes`, prod && !lean ? 2 : 1) as 1 | 2,
      glitchtipAllInOne: bool(ctx, `ops.${stage}.glitchtipAllInOne`, lean),
      workerSize: (str(ctx, `ops.${stage}.workerSize`) ?? (lean ? "small" : "standard")) as
        | "standard"
        | "small",
      tunnelReplicas: num(ctx, `ops.${stage}.tunnelReplicas`, prod && !lean ? 2 : 1),
      containerInsights: bool(ctx, `ops.${stage}.containerInsights`, !lean),
      useRegistry: registryReady,
      natGateways: num(ctx, `ops.${stage}.natGateways`, 1),
      rdsInstanceType:
        str(ctx, `ops.${stage}.rdsInstanceType`) ?? (prod ? "t4g.medium" : "t4g.small"),
      rdsAllocatedGb: num(ctx, `ops.${stage}.rdsAllocatedGb`, prod ? 50 : 20),
      // cache.t4g.* has no offering in me-central-1 (read in the KS account, 17 Nov 2026); cache.t3.micro does.
      cacheNodeType: str(ctx, `ops.${stage}.cacheNodeType`) ?? "cache.t3.micro",
      protectData: prod,
      logRetentionDays: prod ? 90 : 30,
      vpcCidr: prod ? "10.40.0.0/16" : "10.41.0.0/16",
    };
    if (!Number.isInteger(c.natGateways) || c.natGateways < 1 || c.natGateways > 2)
      throw new Error(`ops.${stage}.natGateways must be 1 or 2`);
    if (c.rdsAllocatedGb < 20) throw new Error(`ops.${stage}.rdsAllocatedGb must be at least 20`);
    if (c.cacheNodes !== 1 && c.cacheNodes !== 2)
      throw new Error(`ops.${stage}.cacheNodes must be 1 or 2`);
    if (c.workerSize !== "standard" && c.workerSize !== "small")
      throw new Error(`ops.${stage}.workerSize must be standard or small`);
    if (!Number.isInteger(c.tunnelReplicas) || c.tunnelReplicas < 1 || c.tunnelReplicas > 4)
      throw new Error(`ops.${stage}.tunnelReplicas must be 1 to 4`);
    return c;
  };

  const uploadScan = (stage: StageName): UploadScanConfig => {
    const raw = str(ctx, `uploadBuckets.${stage}`) ?? "";
    const uploadBuckets = [
      ...new Set(
        raw
          .split(",")
          .map((b) => b.trim())
          .filter(Boolean),
      ),
    ];
    for (const b of uploadBuckets)
      if (!S3_BUCKET.test(b)) throw new Error(`uploadBuckets.${stage}: ${b} is not a bucket name`);
    return { stage, uploadBuckets };
  };

  const logForwarding = (stage: StageName): LogForwardingConfig | null => {
    const key = (k: string) => `logs.betterStack.${stage}.${k}`;
    const tokenSecretName = str(ctx, key("secret"));
    const endpoint = str(ctx, key("endpoint"));
    const logGroups = (str(ctx, key("groups")) ?? "")
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean);
    // Off unless the owner supplied every part: a half-filled setup forwards nothing.
    if (!tokenSecretName || !endpoint || logGroups.length === 0) return null;
    if (!TOKEN_SECRET.test(tokenSecretName))
      throw new Error(`${key("secret")} must be a Secrets Manager name under academorix/`);
    if (!FIREHOSE_ENDPOINT.test(endpoint))
      throw new Error(`${key("endpoint")} must be https://<ingesting host>/aws-firehose`);
    for (const g of logGroups)
      if (!LOG_GROUP.test(g)) throw new Error(`${key("groups")}: ${g} is not a log group name`);
    const levels = (str(ctx, key("levels")) ?? "error,warn")
      .split(",")
      .map((l) => l.trim())
      .filter(Boolean);
    for (const l of levels)
      if (!(LOG_LEVELS as readonly string[]).includes(l))
        throw new Error(`${key("levels")}: ${l} is not one of ${LOG_LEVELS.join(", ")}`);
    if (levels.length === 0) throw new Error(`${key("levels")} must name at least one level`);
    return {
      stage,
      tokenSecretName,
      endpoint,
      logGroups: [...new Set(logGroups)],
      levels: [...new Set(levels)] as LogLevel[],
    };
  };

  const componentUsd = { ...DEFAULT_COMPONENT_BUDGET_USD };
  for (const c of COMPONENTS) componentUsd[c] = num(ctx, `budget.${c}`, componentUsd[c]);
  const accountUsd = num(ctx, "budget.account", 1500);
  const bedrockUsd = num(ctx, "budget.bedrock", 200);
  for (const [k, v] of Object.entries({
    account: accountUsd,
    bedrock: bedrockUsd,
    ...componentUsd,
  }))
    if (!(v > 0)) throw new Error(`budget.${k} must be positive`);

  return {
    account,
    alertEmail,
    githubRepo,
    githubSubPrefix,
    githubOidcProviderArn,
    profile,
    ops: { staging: ops("staging"), production: ops("production") },
    uploadScan: { staging: uploadScan("staging"), production: uploadScan("production") },
    logForwarding: { staging: logForwarding("staging"), production: logForwarding("production") },
    security: {
      awsConfig: bool(ctx, "security.awsConfig", true),
      guardDutyDetector: bool(ctx, "security.guardDutyDetector", true),
      cloudTrail: bool(ctx, "security.cloudTrail", true),
      accessAnalyzer: bool(ctx, "security.accessAnalyzer", true),
    },
    status: { run: bool(ctx, "status.run", false), slack: bool(ctx, "status.slack", false) },
    alerts: { betterStack: bool(ctx, "alerts.betterStack", false) },
    ciCache: {
      run: bool(ctx, "ciCache.run", false),
      cpu: lean ? 256 : 512,
      memoryMiB: lean ? 512 : 1024,
      useRegistry: registryReady,
    },
    registry: { rule: bool(ctx, "registry.rule", false) || registryReady, ready: registryReady },
    budgets: { accountUsd, componentUsd, bedrockUsd },
  };
}
