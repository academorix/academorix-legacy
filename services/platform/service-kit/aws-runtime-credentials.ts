// Academorix file contract:
// Purpose: keyless AWS credentials for the services that sign their own AWS calls (SigV4 over fetch, no SDK): the runtime's role from ECS / EKS container credentials, IRSA web identity or, on a self-host only, the EC2 instance role through IMDSv2; cached and refreshed before they expire. Also says whether this process runs self-hosted.
// Boundary: pure apart from the injected fetch / file reader; reads no Encore secret and never logs or returns a credential in an error (errors carry the step, HTTP status and an error word only).
// Runtime: node (encore services; plain unit tests)
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §3 (the host role, no IAM user keys); services/vision/video-analysis batch-client.function.ts (the same container / IRSA order)
import { readFile } from "node:fs/promises";

import {
  activeCloudRegion,
  isSelfhostEnvName,
  isSelfhostMarker,
  SELFHOST_MARKER_NAME,
} from "@academorix/domain";

import { SELFHOST_REGION_ENV as HOST_REGION_ENV } from "./selfhost-region";

/*
 * No static keys (ACA-3137 x7, CTO 3 Dec): on production-selfhost the boundary forbids IAM users and
 * access keys, so a service that once took an IAM user's key pair from two Encore secrets takes its
 * credentials from the runtime instead. Order:
 *   1. ECS / EKS Pod Identity container credentials (AWS_CONTAINER_CREDENTIALS_*),
 *   2. IRSA web identity (AWS_ROLE_ARN + AWS_WEB_IDENTITY_TOKEN_FILE, unsigned STS call),
 *   3. the EC2 instance role through IMDSv2 (token PUT, then the role's credentials), ONLY when the
 *      caller says so (`imds: true`): the self-host app container on the production host, whose
 *      instance metadata allows a hop limit of 2 for the Docker bridge (app-stack.ts). Off a
 *      self-host IMDS is never asked, so a laptop or a test never waits on 169.254.169.254.
 * No identity → null: the caller's feature stays off (it refuses with its "not configured" answer).
 */

/** Temporary (or long-lived) AWS credentials. Never logged. */
export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** Epoch ms; undefined = does not expire. */
  expiresAt?: number;
}

export type CredentialsFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Env = Record<string, string | undefined>;

/** A failed credentials step: the step, HTTP status and an error word, never a value. */
export class AwsCredentialsError extends Error {
  constructor(
    readonly step: string,
    readonly status: number,
    readonly type: string,
  ) {
    super(`aws credentials ${step} failed: ${status} ${type}`);
    this.name = "AwsCredentialsError";
  }
}

const ECS_HOST = "http://169.254.170.2";
/** The EC2 instance metadata service (IMDSv2). */
export const IMDS_HOST = "http://169.254.169.254";
const IMDS_TIMEOUT_MS = 2_000;
const IMDS_TOKEN_TTL_SECONDS = "300";

const xmlTag = (xml: string, tag: string) =>
  new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1] ?? "";

/** The ECS / EKS / EC2 JSON credential document → credentials. */
function fromJson(j: Record<string, string | undefined>, step: string): AwsCredentials {
  if (!j.AccessKeyId || !j.SecretAccessKey) throw new AwsCredentialsError(step, 200, "incomplete");
  return {
    accessKeyId: j.AccessKeyId,
    secretAccessKey: j.SecretAccessKey,
    sessionToken: j.Token,
    expiresAt: j.Expiration ? Date.parse(j.Expiration) : undefined,
  };
}

/** The EC2 instance role's credentials through IMDSv2 (token first; IMDSv1 is never used). */
async function imdsCredentials(send: CredentialsFetch): Promise<AwsCredentials | null> {
  const signal = () => AbortSignal.timeout(IMDS_TIMEOUT_MS);
  const t = await send(`${IMDS_HOST}/latest/api/token`, {
    method: "PUT",
    headers: { "x-aws-ec2-metadata-token-ttl-seconds": IMDS_TOKEN_TTL_SECONDS },
    signal: signal(),
  });
  if (!t.ok) throw new AwsCredentialsError("ImdsToken", t.status, "unavailable");
  const headers = { "x-aws-ec2-metadata-token": (await t.text()).trim() };
  const base = `${IMDS_HOST}/latest/meta-data/iam/security-credentials/`;
  const r = await send(base, { headers, signal: signal() });
  // 404: the instance has no role attached.
  if (r.status === 404) return null;
  if (!r.ok) throw new AwsCredentialsError("ImdsRole", r.status, "unavailable");
  const role = (await r.text()).split("\n")[0]?.trim() ?? "";
  if (!/^[\w+=,.@-]+$/.test(role)) throw new AwsCredentialsError("ImdsRole", r.status, "no_role");
  const c = await send(`${base}${role}`, { headers, signal: signal() });
  if (!c.ok) throw new AwsCredentialsError("ImdsCredentials", c.status, "unavailable");
  return fromJson((await c.json()) as Record<string, string | undefined>, "ImdsCredentials");
}

/**
 * The runtime role's credentials, or null when the platform gives none (local, test, or a
 * platform without a workload identity, or a self-host instance without a role).
 */
export async function runtimeCredentials(opts: {
  env: Env;
  send: CredentialsFetch;
  /** STS region for IRSA. */
  region: string;
  /** Ask the EC2 instance metadata service (self-host only). */
  imds: boolean;
  /** Session name for IRSA (shows in CloudTrail). */
  sessionName?: string;
  readToken?: (path: string) => Promise<string>;
}): Promise<AwsCredentials | null> {
  const { env, send } = opts;
  const readToken = opts.readToken ?? ((p: string) => readFile(p, "utf8"));
  const rel = env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI;
  const full = env.AWS_CONTAINER_CREDENTIALS_FULL_URI;
  if (rel || full) {
    const headers: Record<string, string> = {};
    const tokenFile = env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE;
    const token = tokenFile
      ? (await readToken(tokenFile)).trim()
      : env.AWS_CONTAINER_AUTHORIZATION_TOKEN;
    if (token) headers.authorization = token;
    const r = await send(rel ? `${ECS_HOST}${rel}` : full!, { headers });
    if (!r.ok) throw new AwsCredentialsError("ContainerCredentials", r.status, "unavailable");
    return fromJson((await r.json()) as Record<string, string | undefined>, "ContainerCredentials");
  }
  if (env.AWS_ROLE_ARN && env.AWS_WEB_IDENTITY_TOKEN_FILE) {
    const token = (await readToken(env.AWS_WEB_IDENTITY_TOKEN_FILE)).trim();
    const q = new URLSearchParams({
      Action: "AssumeRoleWithWebIdentity",
      Version: "2011-06-15",
      RoleArn: env.AWS_ROLE_ARN,
      RoleSessionName: opts.sessionName ?? "academorix",
      WebIdentityToken: token,
      DurationSeconds: "900",
    });
    // Unsigned by design: the web identity token is the credential.
    const r = await send(`https://sts.${opts.region}.amazonaws.com/`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: q.toString(),
    });
    const xml = await r.text();
    if (!r.ok)
      throw new AwsCredentialsError("AssumeRoleWithWebIdentity", r.status, xmlTag(xml, "Code"));
    return {
      accessKeyId: xmlTag(xml, "AccessKeyId"),
      secretAccessKey: xmlTag(xml, "SecretAccessKey"),
      sessionToken: xmlTag(xml, "SessionToken"),
      expiresAt: Date.parse(xmlTag(xml, "Expiration")),
    };
  }
  if (opts.imds) return imdsCredentials(send);
  return null;
}

/** Refresh credentials this long before they expire. */
export const REFRESH_BEFORE_MS = 5 * 60_000;

/** One cached source of runtime credentials (one per process and use). */
export class RuntimeCredentials {
  private cached: AwsCredentials | null = null;

  constructor(
    private readonly load: () => Promise<AwsCredentials | null>,
    private readonly now: () => number = Date.now,
  ) {}

  /** Credentials valid for at least {@link REFRESH_BEFORE_MS}, or null when there is no identity. */
  async get(): Promise<AwsCredentials | null> {
    const c = this.cached;
    if (c && (c.expiresAt === undefined || c.expiresAt - this.now() > REFRESH_BEFORE_MS)) return c;
    this.cached = await this.load();
    return this.cached;
  }
}

/** The self-host marker the self-host app container carries (the region model's, infra/selfhost config.ts `SELFHOST_MARKER`). */
export { SELFHOST_MARKER_NAME };

/**
 * Whether this process runs self-hosted: the marker (exactly `ACADEMORIX_SELFHOST=1`, the one marker
 * helper `isSelfhostMarker`, ACA-3982 r2), or an Encore environment name that is exactly
 * `production-selfhost` or `staging-selfhost` (files care-upload-gate's `isSelfHosted`, the same two
 * signals). The name check is the ONE shared rule, `isSelfhostEnvName` in `@academorix/domain`
 * (ACA-3973), never a pattern: a lookalike (`selfhost-dev`, `my-selfhost`, `PRODUCTION-SELFHOST`,
 * `staging-self-host`), an empty name and an unset one never turn on the self-host path (IMDS
 * instance-role credentials, the self-host region); the boot check (./selfhost-boot.ts) refuses a
 * process under such a name outright.
 */
export function runningSelfHosted(env: Env, encoreEnvName: string | null | undefined): boolean {
  return isSelfhostMarker(env[SELFHOST_MARKER_NAME]) || isSelfhostEnvName(encoreEnvName);
}

/**
 * The regions a self-host may run in (infra/selfhost config.ts `SELFHOST_REGIONS`: the GCC region and
 * the interim EU region). Written out (Encore-safe), checked against the list with `satisfies`.
 * ACA-3982 waves r6, r7: no region of the unsigned-region gate (infra/selfhost/unsigned-regions.txt:
 * eu-west-3, me-south-1) is one; a test keeps this list free of every gate entry. A listed region is
 * only ever ACTIVE when the region model accepts it (`activeCloudRegion`), else
 * {@link activeSelfHostRegion} answers null.
 */
export type SelfhostRegion = "me-central-1" | "eu-south-1";
export const SELFHOST_REGIONS = [
  "me-central-1",
  "eu-south-1",
] as const satisfies readonly SelfhostRegion[];

/**
 * The AWS SDK's region variable, which `academorix-up` also writes from the stack's `-c region`
 * (infra `HOST_ENV.awsRegion`). Never read ALONE for a region (ACA-3982 wave r3): it only has to agree
 * with the active region ({@link activeSelfHostRegion}, the video bucket's `videoBucketRegion`).
 */
export const SELFHOST_REGION_ENV = "AWS_REGION";

/**
 * The ACTIVE self-host region (ACA-3982 wave r3, CTO 3 Dec), for a self-host caller that talks to AWS
 * itself (OCR's Textract engine, the assistant's inbound-mail bucket): the region model's one active
 * region (`activeCloudRegion` in @academorix/domain) from the Encore environment name and the host's
 * `ACADEMORIX_SELFHOST_REGION`, never `AWS_REGION` alone. `AWS_REGION`, when it is set as well
 * (`academorix-up` writes both from the stack's `-c region`), must agree, and the answer must be one
 * of the self-host regions. FAIL CLOSED, null (the caller stays off or refuses): off a self-host, and
 * on a self-host whose region is unset, unknown, not a self-host region (staging's own place) or
 * disagreeing with `AWS_REGION`. Nothing here defaults to one region.
 */
export function activeSelfHostRegion(
  env: Env,
  encoreEnvName: string | null | undefined,
): SelfhostRegion | null {
  if (!runningSelfHosted(env, encoreEnvName)) return null;
  const active = activeCloudRegion(encoreEnvName, env[HOST_REGION_ENV], { selfHosted: true });
  if (active === null) return null;
  const aws = env[SELFHOST_REGION_ENV]?.trim().toLowerCase();
  if (aws && aws !== active) return null;
  return SELFHOST_REGIONS.find((r) => r === active) ?? null;
}
