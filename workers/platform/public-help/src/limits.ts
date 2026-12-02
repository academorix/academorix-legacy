/**
 * The edge limits (ADR 0083 section 6 steps 3 and 4): the Workers rate-limiting namespaces take
 * the burst (per visitor and for all visitors, per 60 seconds), then the Durable Object's hourly
 * counters and the credit caps (counters.ts). A binding that throws is a refusal: fail closed.
 */

import type { CounterCall, CreditCaps, ReserveResult, TakeResult } from "./counters.ts";
import type { Env } from "./env.ts";

/** The outcome of the burst limits. */
export type BurstResult = "ok" | "visitor_burst" | "global_burst" | "unavailable";

/** The global burst bucket's key (one bucket for every visitor). */
export const GLOBAL_KEY = "all-visitors";

/** The single counters object's name. */
export const COUNTERS_NAME = "public-help";

/** Take one request from the per-visitor and the global burst limits. */
export async function burstLimit(
  env: Pick<Env, "RL_VISITOR" | "RL_GLOBAL">,
  visitor: string,
): Promise<BurstResult> {
  try {
    if (!(await env.RL_VISITOR.limit({ key: visitor })).success) return "visitor_burst";
    if (!(await env.RL_GLOBAL.limit({ key: GLOBAL_KEY })).success) return "global_burst";
    return "ok";
  } catch {
    return "unavailable";
  }
}

/** One call to the counters object; null when it fails. */
async function call(env: Pick<Env, "COUNTERS">, body: CounterCall): Promise<string | null> {
  try {
    const stub = env.COUNTERS.get(env.COUNTERS.idFromName(COUNTERS_NAME));
    const res = await stub.fetch(
      new Request("https://counters.internal/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    if (!res.ok) return null;
    const out = (await res.json()) as { result?: unknown };
    return typeof out.result === "string" ? out.result : null;
  } catch {
    return null;
  }
}

/** Take one question from the hourly counters; null when they cannot be reached. */
export async function takeHourly(
  env: Pick<Env, "COUNTERS">,
  visitor: string,
  now: Date,
): Promise<TakeResult | null> {
  const r = await call(env, { op: "take", visitor, at: now.toISOString() });
  return r === "ok" || r === "visitor_limit" || r === "global_limit" ? r : null;
}

/** Reserve credits for one answer; null when the counters cannot be reached. */
export async function reserve(
  env: Pick<Env, "COUNTERS">,
  credits: number,
  caps: CreditCaps,
  now: Date,
): Promise<ReserveResult | null> {
  const r = await call(env, { op: "reserve", credits, caps, at: now.toISOString() });
  return r === "ok" || r === "daily_cap" || r === "monthly_cap" ? r : null;
}

/** Settle a reservation with the answer's cost (best effort: the reserve already counted). */
export async function settle(
  env: Pick<Env, "COUNTERS">,
  reserved: number,
  actual: number,
  now: Date,
): Promise<void> {
  await call(env, { op: "settle", reserved, actual, at: now.toISOString() });
}
