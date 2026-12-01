import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/*
 * Signed calls from the GPU worker (ADR 0045). Pure functions; `worker-api.ts` wires them.
 *
 * - The service never hands out `VideoWorkerCallbackSecret`, and no key that can read video ever
 *   sits in the Batch job's environment (DescribeJobs, the ECS console, task metadata and CloudTrail
 *   all show it). Two keys per job, both HMAC-SHA256 of the secret:
 *     enrol key    ("academorix-video-worker/enrol/v1\n<tenant>\n<job>"): the only key in the job's
 *                  environment (`VIDEO_ENROL_TOKEN`). It signs `start` and nothing else, and
 *                  `start` is accepted once per AWS Batch attempt, only while Batch reports that
 *                  attempt starting or running (batch-runner.ts).
 *     attempt key  ("academorix-video-worker/v2\n<tenant>\n<job>\n<attempt>"): handed to the
 *                  worker in `start`'s HTTPS answer, never stored or logged; it signs `outputs` and
 *                  `complete` for that attempt only. A later attempt's start retires it.
 *   A key signs one job's calls only; a forged tenant or job id simply derives the wrong key.
 * - Each call carries `X-Video-Timestamp` (unix seconds), `X-Video-Nonce` (16–64 hex) and
 *   `X-Video-Signature` = hex HMAC-SHA256(key, "<ts>\n<nonce>\n<sha256 hex of the raw body>").
 *   The Python side (`workers/academorix/vision-worker/src/worker/batch.py` `sign`) is the same function; both test
 *   suites check one shared vector.
 * - Older than 5 minutes (or more than 5 minutes ahead) is `expired`; a nonce seen before is
 *   `replayed` (the caller records nonces for the window). Comparison is constant time.
 */

export const WORKER_ENROL_CONTEXT = "academorix-video-worker/enrol/v1";
export const WORKER_ATTEMPT_CONTEXT = "academorix-video-worker/v2";
export const WORKER_CLOCK_SKEW_S = 300;

const sha256Hex = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

/** The enrol key (hex): in the job's environment; signs `start` only. */
export function deriveEnrolKey(secret: string, tenantId: string, jobId: string): string {
  return createHmac("sha256", secret)
    .update(`${WORKER_ENROL_CONTEXT}\n${tenantId}\n${jobId}`)
    .digest("hex");
}

/** The attempt key (hex): given out by `start`; signs that attempt's `outputs` and `complete`. */
export function deriveAttemptKey(
  secret: string,
  tenantId: string,
  jobId: string,
  attempt: number,
): string {
  return createHmac("sha256", secret)
    .update(`${WORKER_ATTEMPT_CONTEXT}\n${tenantId}\n${jobId}\n${attempt}`)
    .digest("hex");
}

/** The signature of one call (hex). */
export function signWorkerCall(keyHex: string, ts: string, nonce: string, body: string | Buffer) {
  return createHmac("sha256", Buffer.from(keyHex, "hex"))
    .update(`${ts}\n${nonce}\n${sha256Hex(body)}`)
    .digest("hex");
}

export type WorkerAuthRefusal =
  | "missing_headers"
  | "malformed"
  | "expired"
  | "bad_signature"
  | "replayed";

export interface WorkerCallHeaders {
  timestamp: string | undefined;
  nonce: string | undefined;
  signature: string | undefined;
}

/**
 * Check one call. `seen(nonce)` records the nonce and answers whether it was already used (the
 * check runs only after the signature verified, so an unsigned caller can't fill the store).
 */
export async function verifyWorkerCall(opts: {
  /** The key the call must be signed with (enrol key for `start`, else the attempt key). */
  keyHex: string;
  headers: WorkerCallHeaders;
  body: string;
  nowS: number;
  seen: (nonce: string) => Promise<boolean>;
}): Promise<{ ok: true } | { ok: false; reason: WorkerAuthRefusal }> {
  const { timestamp, nonce, signature } = opts.headers;
  if (!timestamp || !nonce || !signature) return { ok: false, reason: "missing_headers" };
  if (!/^\d{1,12}$/.test(timestamp) || !/^[0-9a-f]{16,64}$/.test(nonce))
    return { ok: false, reason: "malformed" };
  if (!/^[0-9a-f]{64}$/.test(signature)) return { ok: false, reason: "malformed" };
  if (Math.abs(opts.nowS - Number(timestamp)) > WORKER_CLOCK_SKEW_S)
    return { ok: false, reason: "expired" };
  const want = Buffer.from(signWorkerCall(opts.keyHex, timestamp, nonce, opts.body), "hex");
  const got = Buffer.from(signature, "hex");
  if (want.length !== got.length || !timingSafeEqual(want, got))
    return { ok: false, reason: "bad_signature" };
  if (await opts.seen(nonce)) return { ok: false, reason: "replayed" };
  return { ok: true };
}
