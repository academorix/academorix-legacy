/*
 * The video worker stack's parameters (ADR 0045). Everything the owner or CI may change is here,
 * read from CDK context (`-c name=value`, `scripts/ci-context.sh` prints them for CI); nothing
 * secret lives in this package. Same conventions as the platform app (infra/platform, ADR 0044):
 * every stack is pinned to the KS account and a region, and the cost guard is the platform's
 * AcademorixBudgets stack (one budget per `component` tag; this app's tag is `video-worker`).
 */

export type StageName = "staging" | "production";

/** The KS AWS account (as infra/platform); stacks are pinned to it so a wrong profile can't deploy. */
export const DEFAULT_ACCOUNT = "393764321955";

/** Resource tags (as infra/platform `TAGS`); `component` is the cost-allocation key. */
export const TAGS = {
  app: "academorix",
  managedBy: "cdk",
} as const;

/** This app's `component` tag. The CI stack uses the platform's `ci`. */
export const COMPONENT = "video-worker";
export type Component = typeof COMPONENT | "ci";

/**
 * The video worker's monthly cost guard, kept in the platform's AcademorixBudgets stack (us-east-1),
 * not here: one budgets stack per account, which also activates the cost allocation tags. The
 * platform registers it as one more component (infra/platform/src/config.ts: `"video-worker"` in
 * `COMPONENTS`, `"video-worker": 150` in `DEFAULT_COMPONENT_BUDGET_USD`; ADR 0045 §8).
 */
export const PLATFORM_BUDGET = { component: COMPONENT, monthlyUsd: 150 } as const;

export interface WorkerStackConfig {
  /** The AWS account every stack is pinned to (`-c account=`, default the KS account). */
  account: string;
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
  /**
   * Upper bound on vCPUs per compute environment (4 vCPUs per g6.xlarge = 4 jobs at once). There are
   * two (spot, on-demand), so the stack's ceiling is 2 x maxVcpus.
   */
  maxVcpus: number;
  /** Weights object key in the weights bucket, and its sha256 (checked by the worker). */
  weightsKey: string;
  weightsSha256: string;
}

/**
 * The detector's weights (ADR 0073, `docs/policies/third-party-models.md`): the GENERIC RF-DETR
 * Small COCO checkpoint as published with `rfdetr` 1.12.1 (`rfdetr/assets/model_weights.py`,
 * `RF_DETR_SMALL`), Apache-2.0, classes used `person` and `sports ball`. The worker maps the classes
 * and refuses a file whose SHA-256 differs (`worker/detectors/weights.py` holds the same record).
 * A later swap is this record plus an evaluation.
 */
export const GENERIC_WEIGHTS = {
  registerKey: "rfdetr-small-coco",
  objectKey: "models/rfdetr-small-coco/rf-detr-small.pth",
  sourceUrl: "https://repo.roboflow.com/rfdetr/small_coco/checkpoint_best_regular.pth",
  licence: "Apache-2.0",
  sha256: "d81979a9213a2109345158ce9232668df4c1ae52e9b8db3f2ec0a8cbad959b33",
} as const;

/**
 * NOT SHIPPED (ADR 0073): the football fine-tune `rfdetr-small-football-v2`, trained on frames that
 * appear to come from a competition-use-only dataset. Kept as a documented record so nobody mistakes
 * its key for an unknown file; never a default, its file stays on the owner's Mac only.
 */
export const FOOTBALL_V2_WEIGHTS_NOT_SHIPPED = {
  registerKey: "rfdetr-small-football-v2",
  objectKey: "models/rfdetr-small-football-v2/weights.pt",
  sha256: "884bb3517b995369f585d42f17f3512d70c164792810f64f39f5f7307a19c600",
} as const;

export const DEFAULTS = {
  region: "me-central-1",
  instanceTypes: ["g6.xlarge", "g6.2xlarge", "g5.xlarge"],
  maxVcpus: 16,
  weightsKey: GENERIC_WEIGHTS.objectKey,
  weightsSha256: GENERIC_WEIGHTS.sha256,
} as const;

/** Names shared with the Encore service; changing one breaks the submit path. */
export const names = (stage: StageName) => ({
  jobQueue: `academorix-video-${stage}`,
  jobDefinition: `academorix-video-worker-${stage}`,
  submitRole: `academorix-video-submit-${stage}`,
  repository: `academorix-video-worker-${stage}`,
  logGroup: `/academorix/video-worker/${stage}`,
  workerStack: `AcademorixVideoWorker-${stage}`,
  ciRole: `academorix-video-ci-${stage}`,
});

/** The CI stack's id (deployed once per account by the owner). */
export const CI_STACK = "AcademorixVideoCi";

type Ctx = (key: string) => unknown;

const str = (ctx: Ctx, key: string): string | undefined => {
  const v = ctx(key);
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

const accountOf = (ctx: Ctx): string => {
  const account = str(ctx, "account") ?? DEFAULT_ACCOUNT;
  if (!/^\d{12}$/.test(account)) throw new Error("account must be 12 digits");
  return account;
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
    account: accountOf(ctx),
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
  };
  if (missing.length) throw new Error(`missing CDK context: ${missing.join(", ")} (-c name=value)`);
  if (!/^arn:aws:iam::\d{12}:role\/.+/.test(cfg.encoreServiceRoleArn))
    throw new Error("encoreServiceRoleArn must be an IAM role ARN");
  if (!/^[0-9a-f]{64}$/.test(cfg.weightsSha256)) throw new Error("weightsSha256 must be 64 hex");
  if (
    cfg.weightsKey === FOOTBALL_V2_WEIGHTS_NOT_SHIPPED.objectKey ||
    cfg.weightsSha256 === FOOTBALL_V2_WEIGHTS_NOT_SHIPPED.sha256
  )
    throw new Error("the football fine-tune is not shipped (ADR 0073): use the generic weights");
  if (!Number.isInteger(cfg.maxVcpus) || cfg.maxVcpus < 4 || cfg.maxVcpus > 256)
    throw new Error("maxVcpus must be a whole number from 4 to 256");
  if (!cfg.instanceTypes.every((t) => /^(g4dn|g5|g6|g6e)\.[a-z0-9]+$/.test(t)))
    throw new Error("instanceTypes must be single-family NVIDIA GPU types (g4dn, g5, g6, g6e)");
  return cfg;
}

/**
 * The repository's GitHub OIDC `sub` prefix. The repository uses GitHub's IMMUTABLE subject (owner
 * and repository ids: `use_immutable_subject: true`); `gh api
 * repos/academorix/academorix-legacy/actions/oidc/customization/sub` shows it. The old
 * name-based `repo:academorix/academorix-legacy` form matches nothing.
 */
export const DEFAULT_GITHUB_SUB_PREFIX = "repo:academorix@298895523/academorix-legacy@1394036842";
/** The only workflow that may use the video CI roles (pinned on `main` in their trust). */
export const VIDEO_WORKFLOW = ".github/workflows/video-worker.yml";
/** The permissions boundary the platform bootstrap requires on every role (cdk.json context). */
export const CDK_BOUNDARY = "academorix-cdk-boundary";

export interface CiStackConfig {
  /** The AWS account the stack is pinned to (`-c account=`, default the KS account). */
  account: string;
  /** `owner/repo` of the GitHub repository whose workflows may deploy. */
  githubRepo: string;
  /** The OIDC `sub` prefix (immutable form by default). */
  githubSubPrefix: string;
  /**
   * The account's existing GitHub OIDC provider. An account has one provider per URL: the platform
   * stack (infra/platform, `AcademorixInfraCi`) creates it first, so this stack passes its ARN
   * (`scripts/ci-context.sh ci` finds it). Undefined creates one (native CloudFormation, no
   * custom-resource Lambda).
   */
  githubOidcProviderArn?: string;
  /** The GPU region (the worker stack's region). */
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
  const githubRepo = str(ctx, "githubRepo") ?? "academorix/academorix-legacy";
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
    account: accountOf(ctx),
    githubRepo,
    githubSubPrefix,
    githubOidcProviderArn,
    region: str(ctx, "region") ?? DEFAULTS.region,
    stages: stages as StageName[],
  };
}
