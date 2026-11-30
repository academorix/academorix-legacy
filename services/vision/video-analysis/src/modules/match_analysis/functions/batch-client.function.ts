import { readFile } from "node:fs/promises";

import { amzDate, sha256Hex, signV4 } from "#lib/sigv4";

/*
 * AWS Batch from the video service (ADR 0045): JSON over SigV4 `fetch`, no SDK (ADR 0004 / 0024
 * convention, `platform/service-kit/sigv4.ts`). Three calls only — SubmitJob, DescribeJobs, TerminateJob — on the
 * one queue and job definition of this environment's GPU stack.
 *
 * No static keys. The service runs under the IAM role Encore gives it in the app's AWS account; it
 * takes that role's credentials from the runtime (ECS task credentials, EKS Pod Identity or IRSA
 * web identity — whichever the platform provides) and assumes the GPU stack's submit role
 * (`academorix-video-submit-<env>`, whose trust policy names exactly that service role and whose
 * only permissions are the three Batch calls). No identity → the batch runner is unavailable.
 * Errors carry the action, the HTTP status and AWS's error type only.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** Epoch ms; undefined = does not expire. */
  expiresAt?: number;
}

export interface SubmitJobInput {
  jobName: string;
  jobQueue: string;
  jobDefinition: string;
  /** Seconds before Batch stops an attempt (about 3x the video's length). */
  attemptDurationSeconds: number;
  environment: { name: string; value: string }[];
  tags: Record<string, string>;
}

export type BatchJobStatus =
  | "SUBMITTED"
  | "PENDING"
  | "RUNNABLE"
  | "STARTING"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED";

export interface BatchJobView {
  jobId: string;
  status: BatchJobStatus;
  /** AWS's reason (e.g. "Host EC2 … terminated", "Job attempt duration exceeded timeout"). */
  statusReason?: string;
  /** Attempts that have ended (AWS's `attempts` list); the one running now is this + 1. */
  attemptsEnded?: number;
}

export interface BatchClient {
  submitJob(input: SubmitJobInput): Promise<{ jobId: string }>;
  describeJobs(jobIds: string[]): Promise<BatchJobView[]>;
  terminateJob(jobId: string, reason: string): Promise<void>;
}

export class AwsCallError extends Error {
  constructor(
    readonly action: string,
    readonly status: number,
    readonly type: string,
  ) {
    super(`aws ${action} failed: ${status} ${type}`);
  }
}

// --- credentials ------------------------------------------------------------------------------

type Env = Record<string, string | undefined>;

const ECS_HOST = "http://169.254.170.2";

/**
 * The service's own role credentials from the runtime, or null when the platform gives none
 * (local, test, or a platform without a workload identity). Order: ECS / EKS Pod Identity
 * container credentials, then IRSA web identity.
 */
export async function runtimeCredentials(
  env: Env,
  send: FetchLike,
  region: string,
): Promise<AwsCredentials | null> {
  const rel = env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI;
  const full = env.AWS_CONTAINER_CREDENTIALS_FULL_URI;
  if (rel || full) {
    const headers: Record<string, string> = {};
    const tokenFile = env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE;
    const token = tokenFile
      ? (await readFile(tokenFile, "utf8")).trim()
      : env.AWS_CONTAINER_AUTHORIZATION_TOKEN;
    if (token) headers.authorization = token;
    const r = await send(rel ? `${ECS_HOST}${rel}` : full!, { headers });
    if (!r.ok) throw new AwsCallError("ContainerCredentials", r.status, "unavailable");
    const j = (await r.json()) as Record<string, string>;
    return {
      accessKeyId: j.AccessKeyId!,
      secretAccessKey: j.SecretAccessKey!,
      sessionToken: j.Token,
      expiresAt: j.Expiration ? Date.parse(j.Expiration) : undefined,
    };
  }
  if (env.AWS_ROLE_ARN && env.AWS_WEB_IDENTITY_TOKEN_FILE) {
    const token = (await readFile(env.AWS_WEB_IDENTITY_TOKEN_FILE, "utf8")).trim();
    const q = new URLSearchParams({
      Action: "AssumeRoleWithWebIdentity",
      Version: "2011-06-15",
      RoleArn: env.AWS_ROLE_ARN,
      RoleSessionName: "academorix-video-analysis",
      WebIdentityToken: token,
      DurationSeconds: "900",
    });
    // Unsigned by design: the web identity token is the credential.
    const r = await send(`https://sts.${region}.amazonaws.com/`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: q.toString(),
    });
    const xml = await r.text();
    if (!r.ok) throw new AwsCallError("AssumeRoleWithWebIdentity", r.status, xmlTag(xml, "Code"));
    return stsCredentials(xml);
  }
  return null;
}

const xmlTag = (xml: string, tag: string) =>
  new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1] ?? "";

function stsCredentials(xml: string): AwsCredentials {
  return {
    accessKeyId: xmlTag(xml, "AccessKeyId"),
    secretAccessKey: xmlTag(xml, "SecretAccessKey"),
    sessionToken: xmlTag(xml, "SessionToken"),
    expiresAt: Date.parse(xmlTag(xml, "Expiration")),
  };
}

/** One SigV4-signed AWS request (query or JSON). */
async function awsRequest(opts: {
  send: FetchLike;
  creds: AwsCredentials;
  region: string;
  service: string;
  host: string;
  path: string;
  body: string;
  contentType: string;
  now: Date;
}): Promise<Response> {
  const headers: Record<string, string> = {
    host: opts.host,
    "content-type": opts.contentType,
    "x-amz-date": amzDate(opts.now),
  };
  if (opts.creds.sessionToken) headers["x-amz-security-token"] = opts.creds.sessionToken;
  const authorization = signV4({
    method: "POST",
    path: opts.path,
    query: "",
    headers,
    payloadHash: sha256Hex(opts.body),
    region: opts.region,
    service: opts.service,
    accessKeyId: opts.creds.accessKeyId,
    secretAccessKey: opts.creds.secretAccessKey,
  });
  const { host: _host, ...rest } = headers;
  return opts.send(`https://${opts.host}${opts.path}`, {
    method: "POST",
    headers: { ...rest, authorization },
    body: opts.body,
  });
}

async function stsQuery(
  send: FetchLike,
  creds: AwsCredentials,
  region: string,
  params: Record<string, string>,
  now: Date,
): Promise<string> {
  const r = await awsRequest({
    send,
    creds,
    region,
    service: "sts",
    host: `sts.${region}.amazonaws.com`,
    path: "/",
    body: new URLSearchParams({ Version: "2011-06-15", ...params }).toString(),
    contentType: "application/x-www-form-urlencoded",
    now,
  });
  const xml = await r.text();
  if (!r.ok) throw new AwsCallError(params.Action!, r.status, xmlTag(xml, "Code"));
  return xml;
}

// --- the Batch client -------------------------------------------------------------------------

export interface BatchTarget {
  region: string;
  jobQueue: string;
  jobDefinition: string;
  /** The submit role's name; its account is the service role's own (same-account trust). */
  submitRoleName: string;
}

/** Refresh assumed credentials this long before they expire. */
const REFRESH_MS = 120_000;

export class SigV4BatchClient implements BatchClient {
  private assumed: AwsCredentials | null = null;

  constructor(
    private readonly target: BatchTarget,
    private readonly source: () => Promise<AwsCredentials | null>,
    private readonly send: FetchLike = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The submit role's credentials (assumed from the service's own role, cached). */
  async credentials(): Promise<AwsCredentials> {
    const t = this.now().getTime();
    if (this.assumed && (this.assumed.expiresAt ?? Infinity) - REFRESH_MS > t) return this.assumed;
    const base = await this.source();
    if (!base) throw new AwsCallError("Credentials", 0, "no_runtime_identity");
    const region = this.target.region;
    const who = await stsQuery(
      this.send,
      base,
      region,
      { Action: "GetCallerIdentity" },
      this.now(),
    );
    const account = xmlTag(who, "Account");
    if (!/^\d{12}$/.test(account)) throw new AwsCallError("GetCallerIdentity", 200, "no_account");
    const xml = await stsQuery(
      this.send,
      base,
      region,
      {
        Action: "AssumeRole",
        RoleArn: `arn:aws:iam::${account}:role/${this.target.submitRoleName}`,
        RoleSessionName: "academorix-video-analysis",
        DurationSeconds: "900",
      },
      this.now(),
    );
    this.assumed = stsCredentials(xml);
    return this.assumed;
  }

  private async call<T>(action: string, path: string, payload: unknown): Promise<T> {
    const r = await awsRequest({
      send: this.send,
      creds: await this.credentials(),
      region: this.target.region,
      service: "batch",
      host: `batch.${this.target.region}.amazonaws.com`,
      path,
      body: JSON.stringify(payload),
      contentType: "application/json",
      now: this.now(),
    });
    const text = await r.text();
    if (!r.ok) {
      let type = "error";
      try {
        type = String(
          (JSON.parse(text) as { __type?: string }).__type ??
            r.headers.get("x-amzn-errortype") ??
            "error",
        );
      } catch {
        type = r.headers.get("x-amzn-errortype") ?? "error";
      }
      throw new AwsCallError(action, r.status, type.split(":")[0]!.slice(0, 80));
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  async submitJob(input: SubmitJobInput): Promise<{ jobId: string }> {
    const r = await this.call<{ jobId: string }>("SubmitJob", "/v1/submitjob", {
      jobName: input.jobName,
      jobQueue: input.jobQueue,
      jobDefinition: input.jobDefinition,
      timeout: { attemptDurationSeconds: input.attemptDurationSeconds },
      containerOverrides: { environment: input.environment },
      tags: input.tags,
      propagateTags: true,
    });
    return { jobId: r.jobId };
  }

  async describeJobs(jobIds: string[]): Promise<BatchJobView[]> {
    if (!jobIds.length) return [];
    const r = await this.call<{
      jobs?: (Omit<BatchJobView, "attemptsEnded"> & { attempts?: unknown[] })[];
    }>("DescribeJobs", "/v1/describejobs", { jobs: jobIds.slice(0, 100) });
    return (r.jobs ?? []).map((j) => ({
      jobId: j.jobId,
      status: j.status,
      statusReason: j.statusReason,
      attemptsEnded: Array.isArray(j.attempts) ? j.attempts.length : 0,
    }));
  }

  async terminateJob(jobId: string, reason: string): Promise<void> {
    await this.call("TerminateJob", "/v1/terminatejob", { jobId, reason: reason.slice(0, 200) });
  }
}

/** A Batch client for tests: records submissions and answers scripted statuses. */
export class FakeBatchClient implements BatchClient {
  readonly submitted: SubmitJobInput[] = [];
  readonly terminated: { jobId: string; reason: string }[] = [];
  readonly statuses = new Map<string, BatchJobView>();
  failSubmit = false;
  private n = 0;

  submitJob(input: SubmitJobInput): Promise<{ jobId: string }> {
    if (this.failSubmit)
      return Promise.reject(new AwsCallError("SubmitJob", 400, "ClientException"));
    this.submitted.push(input);
    const jobId = `aws-job-${++this.n}`;
    this.statuses.set(jobId, { jobId, status: "RUNNABLE" });
    return Promise.resolve({ jobId });
  }

  describeJobs(jobIds: string[]): Promise<BatchJobView[]> {
    return Promise.resolve(
      jobIds.flatMap((id) => (this.statuses.has(id) ? [this.statuses.get(id)!] : [])),
    );
  }

  terminateJob(jobId: string, reason: string): Promise<void> {
    this.terminated.push({ jobId, reason });
    const s = this.statuses.get(jobId);
    if (s) this.statuses.set(jobId, { jobId, status: "FAILED", statusReason: reason });
    return Promise.resolve();
  }

  /** Batch moved the job on (RUNNING, a spot retry's next attempt, …). */
  setStatus(jobId: string, status: BatchJobStatus, attemptsEnded = 0, statusReason?: string) {
    this.statuses.set(jobId, { jobId, status, attemptsEnded, statusReason });
  }

  /** The submitted job's environment as a map (tests read the job id / token from it). */
  envOf(i: number): Record<string, string> {
    return Object.fromEntries((this.submitted[i]?.environment ?? []).map((e) => [e.name, e.value]));
  }
}
