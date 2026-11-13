import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/*
 * Signed calls from the GPU worker (ADR 0045). Pure functions; `worker-api.ts` wires them.
 *
 * - The service never hands out `VideoWorkerCallbackSecret`. Each Batch job gets a per-job key:
 *   HMAC-SHA256(secret, "academorix-video-worker/v1\n<tenant public id>\n<job public id>"). The key
 *   signs that job's calls only; a worker can't speak for another job or another academy, and a
 *   forged tenant id simply derives the wrong key.
 * - Each call carries `X-Video-Timestamp` (unix seconds), `X-Video-Nonce` (16–64 hex) and
 *   `X-Video-Signature` = hex HMAC-SHA256(job key, "<ts>\n<nonce>\n<sha256 hex of the raw body>").
 *   The Python side (`workers/video-analysis/worker/batch.py` `sign`) is the same function; both test
 *   suites check one shared vector.
 * - Older than 5 minutes (or more than 5 minutes ahead) is `expired`; a nonce seen before is
 *   `replayed` (the caller records nonces for the window). Comparison is constant time.
 */

export const WORKER_KEY_CONTEXT = "academorix-video-worker/v1";
export const WORKER_CLOCK_SKEW_S = 300;

const sha256Hex = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

/** The per-job key (hex) for one academy's job. */
export function deriveJobKey(secret: string, tenantId: string, jobId: string): string {
  return createHmac("sha256", secret)
    .update(`${WORKER_KEY_CONTEXT}\n${tenantId}\n${jobId}`)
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
  secret: string;
  tenantId: string;
  jobId: string;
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
  const key = deriveJobKey(opts.secret, opts.tenantId, opts.jobId);
  const want = Buffer.from(signWorkerCall(key, timestamp, nonce, opts.body), "hex");
  const got = Buffer.from(signature, "hex");
  if (want.length !== got.length || !timingSafeEqual(want, got))
    return { ok: false, reason: "bad_signature" };
  if (await opts.seen(nonce)) return { ok: false, reason: "replayed" };
  return { ok: true };
}
