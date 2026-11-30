import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Replay store for this service's writes (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "assistant/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * A write the assistant previewed (MCP billing tools, spec 058 E.42; the chat agent's approval
 * card), waiting for the person's yes (confirmations.ts). Single use (deleted when used), the
 * person's own (keyed by tenant + user), bound to its channel, tool and arguments, and it expires.
 *
 * On the no-eviction `strictCluster` (ACA-2893): a token the person was shown is never evicted
 * between the preview and their yes. A full cluster refuses the new token instead, and the write
 * answers a retryable error with no preview (confirmations.ts).
 */
export interface ConfirmKey {
  tenant: string;
  user: string;
  token: string;
}
export interface Confirmation {
  /** mcp | chat */
  channel: string;
  tool: string;
  /** The exact arguments that were previewed (canonical JSON). */
  args: string;
  /** The resolved write (record ids, canonical JSON), re-checked inside the write. */
  subject: string;
  /** chat only: the question and the model's tool call. */
  turnId: string | null;
  toolCallId: string | null;
  /** Epoch ms after which the yes no longer counts. */
  expiresAt: number;
}
export const confirmations = new StructKeyspace<ConfirmKey, Confirmation>(strictCluster, {
  keyPattern: "assistant/confirm/:tenant/:user/:token",
  defaultExpiry: expireInMinutes(15),
});

/**
 * A chat agent question paused on the person (an `ask_user` question or an approval card),
 * docs/plans/ai-assistant-phases-2026-11-11.md §2.3: the conversation so far as the model saw
 * it (allow-listed tool results, never special-category content), the record handles and the
 * pending question, so the answer can arrive on the same socket or a new one. The person's own;
 * deleted when the question ends.
 */
export interface TurnKey {
  tenant: string;
  user: string;
  turn: string;
}
export const agentTurns = new StructKeyspace<TurnKey, { state: string }>(cluster, {
  keyPattern: "assistant/turn/:tenant/:user/:turn",
  defaultExpiry: expireInMinutes(15),
});

/**
 * Fingerprints (sha-256) of the person's recent web answers (plan item 11), never the text: a
 * later question drops a matching answer from its client-kept history (agent/web-turn.ts
 * `dropWebAnswers`), so a web page's words never reach a records question. 24 hours, at most 20.
 */
export interface WebAnswersKey {
  tenant: string;
  user: string;
}
export const webAnswers = new StructKeyspace<WebAnswersKey, { hashes: string[] }>(cluster, {
  keyPattern: "assistant/web-answers/:tenant/:user",
  defaultExpiry: expireInHours(24),
});

/**
 * The public help chat's per-visitor counter (public-help.ts): keyed by a salted, day-scoped hash
 * of the visitor's address (public-help-rule.ts `visitorKey`), never the address itself.
 */
export const publicHelpCounter = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "assistant/public-help/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(70),
});
