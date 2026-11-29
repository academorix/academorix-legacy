import { headers } from "next/headers";

/**
 * The headers that make the API count a visitor's own address, not this Worker's. The API
 * trusts a forwarded address only with `X-Academorix-Edge-Proof` equal to its secret
 * `EdgeWorkerSharedSecret`; this Worker holds the same value as `EDGE_WORKER_SHARED_SECRET`
 * (a server-side binding, never exposed to the browser). Without the binding, or without the edge-set
 * `CF-Connecting-IP`, nothing is sent and the API limits by this Worker's address.
 */
export async function edgeForwardHeaders(): Promise<Record<string, string>> {
  const proof = process.env.EDGE_WORKER_SHARED_SECRET;
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  return ip && proof ? { "X-Forwarded-For": ip, "X-Academorix-Edge-Proof": proof } : {};
}

/**
 * Only the proof (no visitor address), for a call that has no visitor: a render's counting beacon
 * (`POST /website/public/fallback-report`). The website service answers a beacon without it as if
 * it did not exist, so an unset binding means the count is simply not recorded. Server only: the
 * value is a Worker binding and never reaches the browser.
 */
export function edgeProofHeader(): Record<string, string> {
  const proof = process.env.EDGE_WORKER_SHARED_SECRET;
  return proof ? { "X-Academorix-Edge-Proof": proof } : {};
}
