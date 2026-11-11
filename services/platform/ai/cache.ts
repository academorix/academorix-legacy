import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";
import type { ModelStatus } from "./provider-status";

/** Replay store for the settings write (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "ai/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Fixed-window counters for model calls (per user per minute, per tenant per hour). */
export const callCounter = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "ai/rl/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(70),
});

/**
 * The last known state of a provider + model id (no tenant, no prompt): set by every real call's
 * outcome and by the operator's "check model". Settings → AI shows "model not callable" from it.
 */
export const modelStatusStore = new StructKeyspace<
  { provider: string; model: string },
  { status: Exclude<ModelStatus, "unknown">; httpStatus: number; checkedAt: string }
>(cluster, {
  keyPattern: "ai/model-status/:provider/:model",
  defaultExpiry: expireInHours(24 * 30),
});

/**
 * A product tool loop's question budget (ai.step, C17): the last step that ran and the tokens
 * so far. Counts only; keyed by the caller so one person's question never spends another's.
 */
export const turnBudgets = new StructKeyspace<
  { tenant: string; user: string; turn: string },
  { steps: number; tokens: number }
>(cluster, {
  keyPattern: "ai/turn/:tenant/:user/:turn",
  defaultExpiry: expireInMinutes(30),
});
