/*
 * The video worker stack's parameters (ADR 0043). Everything the owner or CI may change is here,
 * read from CDK context (`-c name=value`); nothing secret lives in this package. The budget email
 * is passed at deploy time (CI reads it from Infisical `/ci` → `BUDGET_ALERT_EMAIL`) and never
 * committed.
 */

export type StageName = "staging" | "production";

export interface WorkerStackConfig {
  /** `staging` or `production`: matches the Encore side's names (batch-config.ts). */
  stage: StageName;
  /**
   * The GPU region. Default me-central-1 (UAE): it offers g6 (NVIDIA L4) and g5 (A10G); eu-west-1
   * (Ireland) is the documented fallback. Changing it also changes `VIDEO_GPU_REGION` in the
   * service (services/coaching/video-analysis/batch-config.ts).
   */
  region: string;
  /** The IAM role Encore runs the video-analysis service under (same account; the trust anchor). */
  encoreServiceRoleArn: string;
  /** The image tag CI pushed (the git sha). */
  imageTag: string;
  /** GPU instance types, one GPU each (the job asks for exactly one). */
  instanceTypes: string[];
  /** Upper bound on vCPUs per compute environment (4 vCPUs per g6.xlarge = 4 jobs at once). */
  maxVcpus: number;
  /** Weights object key in the weights bucket, and its sha256 (checked by the worker). */
  weightsKey: string;
  weightsSha256: string;
  /** Monthly cost alert in US$ (alerts at 50 / 80 / 100%). */
  budgetUsd: number;
  /** Where the budget alerts go. Passed at deploy time, never committed. */
  budgetEmail: string;
}

/** The current football model (rfdetr-small-football-v2, ADR 0042 register). */
export const FOOTBALL_WEIGHTS_SHA256 =
  "884bb3517b995369f585d42f17f3512d70c164792810f64f39f5f7307a19c600";

export const DEFAULTS = {
  region: "me-central-1",
  instanceTypes: ["g6.xlarge", "g6.2xlarge", "g5.xlarge"],
  maxVcpus: 16,
  weightsKey: "models/rfdetr-small-football-v2/weights.pt",
  weightsSha256: FOOTBALL_WEIGHTS_SHA256,
  budgetUsd: 150,
} as const;

/** Names shared with the Encore service; changing one breaks the submit path. */
export const names = (stage: StageName) => ({
  jobQueue: `academorix-video-${stage}`,
  jobDefinition: `academorix-video-worker-${stage}`,
  submitRole: `academorix-video-submit-${stage}`,
  repository: `academorix-video-worker-${stage}`,
  logGroup: `/academorix/video-worker/${stage}`,
  budget: `academorix-video-${stage}`,
  workerStack: `AcademorixVideoWorker-${stage}`,
  budgetStack: `AcademorixVideoBudget-${stage}`,
  ciRole: `academorix-video-ci-${stage}`,
});

type Ctx = (key: string) => unknown;

const str = (ctx: Ctx, key: string): string | undefined => {
  const v = ctx(key);
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

/** The config from CDK context; throws with the missing names (synth stops before anything). */
export function configFromContext(ctx: Ctx): WorkerStackConfig {
  const stage = str(ctx, "stage") ?? "staging";
  if (stage !== "staging" && stage !== "production")
    throw new Error(`stage must be staging or production, not ${stage}`);
  const missing: string[] = [];
  const need = (k: string) => {
    const v = str(ctx, k);
    if (!v) missing.push(k);
    return v ?? "";
  };
  const cfg: WorkerStackConfig = {
    stage,
    region: str(ctx, "region") ?? DEFAULTS.region,
    encoreServiceRoleArn: need("encoreServiceRoleArn"),
    imageTag: need("imageTag"),
    instanceTypes: (str(ctx, "instanceTypes") ?? DEFAULTS.instanceTypes.join(","))
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    maxVcpus: Number(str(ctx, "maxVcpus") ?? DEFAULTS.maxVcpus),
    weightsKey: str(ctx, "weightsKey") ?? DEFAULTS.weightsKey,
    weightsSha256: (str(ctx, "weightsSha256") ?? DEFAULTS.weightsSha256).toLowerCase(),
    budgetUsd: Number(str(ctx, "budgetUsd") ?? DEFAULTS.budgetUsd),
    budgetEmail: need("budgetEmail"),
  };
  if (missing.length) throw new Error(`missing CDK context: ${missing.join(", ")} (-c name=value)`);
  if (!/^arn:aws:iam::\d{12}:role\/.+/.test(cfg.encoreServiceRoleArn))
    throw new Error("encoreServiceRoleArn must be an IAM role ARN");
  if (!/^[0-9a-f]{64}$/.test(cfg.weightsSha256)) throw new Error("weightsSha256 must be 64 hex");
  if (!Number.isInteger(cfg.maxVcpus) || cfg.maxVcpus < 4 || cfg.maxVcpus > 256)
    throw new Error("maxVcpus must be a whole number from 4 to 256");
  if (!(cfg.budgetUsd > 0)) throw new Error("budgetUsd must be positive");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cfg.budgetEmail))
    throw new Error("budgetEmail is not an email");
  if (!cfg.instanceTypes.every((t) => /^(g4dn|g5|g6|g6e)\.[a-z0-9]+$/.test(t)))
    throw new Error("instanceTypes must be single-family NVIDIA GPU types (g4dn, g5, g6, g6e)");
  return cfg;
}

/**
 * The repository's GitHub OIDC `sub` prefix. The repository uses GitHub's IMMUTABLE subject (owner
 * and repository ids: `use_immutable_subject: true`); `gh api
 * repos/figentra/academorix-legacy/actions/oidc/customization/sub` shows it. The old
 * `repo:figentra/academorix-legacy` form matches nothing.
 */
export const DEFAULT_GITHUB_SUB_PREFIX = "repo:figentra@314302700/academorix-legacy@1394036842";
/** The only workflow that may use the video CI roles (pinned on `main` in their trust). */
export const VIDEO_WORKFLOW = ".github/workflows/video-worker.yml";
/** The permissions boundary the platform bootstrap requires on every role (cdk.json context). */
export const CDK_BOUNDARY = "academorix-cdk-boundary";

export interface CiStackConfig {
  /** `owner/repo` of the GitHub repository whose workflows may deploy. */
  githubRepo: string;
  /** The OIDC `sub` prefix (immutable form by default). */
  githubSubPrefix: string;
  /**
   * The account's existing GitHub OIDC provider. An account has one provider per URL: the platform
   * stack (infra/platform, `AcademorixInfraCi`) creates it first, so this stack passes its ARN.
   * Undefined creates one (native CloudFormation, no custom-resource Lambda).
   */
  githubOidcProviderArn?: string;
  /** The GPU region (the worker stack's region; the budget stack is in us-east-1). */
  region: string;
  /**
   * The stages whose CI roles this account gets (`-c stages=staging`). Required, no default: an
   * account where only production runs must never get a staging role. Both only when staging and
   * production share one account (each role still reaches only its own stage's stacks).
   */
  stages: StageName[];
}

export function ciConfigFromContext(ctx: Ctx): CiStackConfig {
  const raw = str(ctx, "stages");
  if (!raw)
    throw new Error(
      "missing CDK context: stages (-c stages=staging, -c stages=production, or both when they share the account)",
    );
  const stages = [...new Set(raw.split(",").map((s) => s.trim()))].filter(Boolean);
  for (const s of stages)
    if (s !== "staging" && s !== "production")
      throw new Error(`stages must be staging and/or production, not ${s}`);
  const githubRepo = str(ctx, "githubRepo") ?? "figentra/academorix-legacy";
  if (!/^[\w.-]+\/[\w.-]+$/.test(githubRepo)) throw new Error("githubRepo must be owner/repo");
  const githubSubPrefix = str(ctx, "githubSubPrefix") ?? DEFAULT_GITHUB_SUB_PREFIX;
  if (!/^repo:[^:*]+$/.test(githubSubPrefix))
    throw new Error("githubSubPrefix must look like repo:<owner>/<repo> (no wildcard, no ':')");
  const githubOidcProviderArn = str(ctx, "githubOidcProviderArn");
  if (
    githubOidcProviderArn &&
    !/^arn:aws:iam::\d{12}:oidc-provider\/.+/.test(githubOidcProviderArn)
  )
    throw new Error("githubOidcProviderArn must be an IAM OIDC provider ARN");
  return {
    githubRepo,
    githubSubPrefix,
    githubOidcProviderArn,
    region: str(ctx, "region") ?? DEFAULTS.region,
    stages: stages as StageName[],
  };
}
