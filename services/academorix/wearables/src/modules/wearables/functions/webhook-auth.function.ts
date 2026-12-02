// Academorix file contract:
// Purpose: The Footbar webhook intake's checks, pure: path-token match with a rotation pair, the event-time replay window, the dedupe-then-queue decision and the endpoint's rate rules (ACA-2952, flag wearables.webhookAuthV2).
// Boundary: what webhook-auth.function declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { createHash, timingSafeEqual } from "node:crypto";

import { safeEqual } from "@academorix/backend-kit/token-crypto";
import { parseWebhook, type FootbarWebhookEvent } from "@academorix/footbar";

import type { RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";

/*
 * Footbar webhook authentication (ACA-2952, HIGH; behind `wearables.webhookAuthV2`).
 *
 * Footbar does NOT sign its webhook deliveries and publishes no source IP ranges. Checked on
 * 1 Dec 2026 against the live developer guide (`GET https://developers.footbar.com/schema/`,
 * section "Using webhooks") and the copy pinned in `packages/academorix/footbar/assets/spec/footbar-v1.yaml`:
 * the delivery is a plain JSON POST (object_type, object_id, aspect_type, updates, user_id,
 * event_time) with no signature header, no shared secret and no address list. So, instead of a
 * signature check, with the flag on:
 *
 *   1. Path token with rotation: `FootbarWebhookPathToken` holds one value, or two separated by a
 *      comma while one is rotated (`<new>,<old>`). Either matches; every configured value is always
 *      compared (hashed first, constant time), so neither the match nor the length leaks. A value
 *      shorter than `WEBHOOK_TOKEN_MIN_LENGTH` is a placeholder and counts as unset.
 *   2. No IP allow-list: Footbar publishes none, and we do not invent one. The rate rules below
 *      bound what any one network can send instead.
 *   3. Replay window: an event whose `event_time` is older than `WEBHOOK_MAX_EVENT_AGE_MS`, more
 *      than `WEBHOOK_MAX_CLOCK_SKEW_MS` in the future, or unreadable is acked (200, so Footbar does
 *      not retry it) and dropped. Inside the window the dedupe store (`webhook_deliveries`, keyed
 *      `(object_id, aspect_type, event_time)`, the time re-written one way by
 *      `canonicalIdempotencyKey`) answers a replay as a duplicate; it keeps keys for
 *      `WEBHOOK_DEDUPE_TTL_DAYS`, longer than the window, so a replay can never fall between the two.
 *      A stale drop is counted on the user's `footbar_users` rows (ACA-2983) and the daily
 *      reconcile (`webhook-reconcile.function.ts`) fetches that user's recent sessions, so a late
 *      delivery no longer loses the session.
 *   4. Rate limits per client network: `WEBHOOK_RATE_RULE` on every request and the miss-only
 *      `WEBHOOK_MISS_RULE` on wrong tokens (429 once spent).
 *
 * With the flag off the intake behaves as before: one token, compared whole; no window.
 * Nothing here logs: the caller logs outcomes and ids only, never the token or the body.
 */

/** The shortest path token accepted with the flag on; a shorter value counts as unset. */
export const WEBHOOK_TOKEN_MIN_LENGTH = 32;

/** The oldest event accepted (Footbar retries a delivery up to 3 times "shortly after" the event). */
export const WEBHOOK_MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1000;

/** How far in the future an `event_time` may be (clock skew between Footbar and us). */
export const WEBHOOK_MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** How long the dedupe store keeps a delivery key; must outlive the replay window. */
export const WEBHOOK_DEDUPE_TTL_DAYS = 8;

/**
 * Every request, per client network. Footbar sends from its own servers, so all genuine traffic
 * shares one counter: a full squad finishing a session is a burst of a few dozen events.
 */
export const WEBHOOK_RATE_RULE: RateLimitRule = {
  bucket: "footbar-webhook",
  max: 300,
  windowMs: 60_000,
  sliding: true,
};

/** Wrong path tokens only, per client network: a guesser is refused long before a token is found. */
export const WEBHOOK_MISS_RULE: RateLimitRule = {
  bucket: "footbar-webhook-miss",
  max: 10,
  windowMs: 10 * 60_000,
  sliding: true,
};

/** The configured path tokens, current first. */
export interface WebhookTokens {
  current: string | null;
  previous: string | null;
}

/** Which configured token a presented one matched. */
export type WebhookTokenMatch = "current" | "previous" | "none";

const usable = (v: string | null | undefined): string | null => {
  const t = v?.trim();
  return t && t.length >= WEBHOOK_TOKEN_MIN_LENGTH ? t : null;
};

/**
 * The tokens a `FootbarWebhookPathToken` value carries: `<current>` or `<current>,<previous>`
 * during a rotation. A missing or short value, or a third part, gives no token for that slot.
 */
export function webhookTokensFrom(raw: string | null | undefined): WebhookTokens {
  const parts = (raw ?? "").split(",");
  if (parts.length > 2) return { current: null, previous: null };
  return { current: usable(parts[0]), previous: usable(parts[1]) };
}

const digest = (v: string) => createHash("sha256").update(v, "utf8").digest();

/** Constant-time equality of two strings of any length (hashed, so the length does not leak). */
function sameToken(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * Which configured token `presented` is. Both slots are always compared (an unset slot against a
 * fixed filler), so the time taken says nothing about which one matched or whether one is set.
 */
export function matchWebhookToken(presented: string, tokens: WebhookTokens): WebhookTokenMatch {
  const filler = "\u0000unset-footbar-webhook-token\u0000";
  const okCurrent = sameToken(presented, tokens.current ?? filler) && tokens.current !== null;
  const okPrevious = sameToken(presented, tokens.previous ?? filler) && tokens.previous !== null;
  if (!presented) return "none";
  return okCurrent ? "current" : okPrevious ? "previous" : "none";
}

/** Where an `event_time` falls against the replay window. */
export type EventTimeVerdict = "fresh" | "stale" | "future" | "invalid";

/** Footbar's documented format, `YYYY-MM-DDTHH:mm:ssZ` (fractions and offsets accepted). */
const EVENT_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** Whether `eventTime` is inside the replay window at `nowMs`. */
export function eventTimeVerdict(eventTime: string, nowMs: number): EventTimeVerdict {
  if (!EVENT_TIME.test(eventTime)) return "invalid";
  const at = Date.parse(eventTime);
  if (!Number.isFinite(at)) return "invalid";
  if (at > nowMs + WEBHOOK_MAX_CLOCK_SKEW_MS) return "future";
  if (at < nowMs - WEBHOOK_MAX_EVENT_AGE_MS) return "stale";
  return "fresh";
}

/**
 * The dedupe key with its `event_time` written one way (flag on; ACA-2952 adversarial verify).
 * `@academorix/footbar` keys a delivery on the raw `event_time` text, so one instant written
 * another way (`…:00Z`, `…:00.000Z`, `…:00+00:00`, `T24:00:00Z`, a rolled-over day) would be a
 * new key, and a captured delivery could be replayed inside the window as "new". The time is
 * re-written in UTC to the millisecond, with `.000` dropped so Footbar's own documented form
 * (`YYYY-MM-DDTHH:mm:ssZ`) keeps the key it had before the flag. `eventTime` is the key's suffix
 * (`footbar:<object_id>:<aspect>:<event_time>`); a key that does not end with it, or a time
 * that does not parse, is returned unchanged.
 */
export function canonicalIdempotencyKey(idempotencyKey: string, eventTime: string): string {
  const at = Date.parse(eventTime);
  if (!Number.isFinite(at) || !eventTime || !idempotencyKey.endsWith(`:${eventTime}`))
    return idempotencyKey;
  const canonical = new Date(at).toISOString().replace(/\.000Z$/, "Z");
  return `${idempotencyKey.slice(0, -eventTime.length)}${canonical}`;
}

/**
 * The path token of a webhook request URL (the last path segment, percent-decoded). With
 * `strict` (flag on) a segment that does not decode is no token (404, counted as a miss) instead
 * of an error the handler would answer 200, which told a stranger the endpoint exists and skipped
 * the miss count. Flag off it throws as before.
 */
export function webhookPathToken(url: string | undefined, strict: boolean): string {
  const segment = new URL(url ?? "/", "http://webhook.local").pathname.split("/").pop() ?? "";
  if (!strict) return decodeURIComponent(segment);
  try {
    return decodeURIComponent(segment);
  } catch {
    return "";
  }
}

/** The query parameter of the webhook URL that carries the token (trace leak f2). */
export const WEBHOOK_TOKEN_PARAM = "token";

/**
 * The token of a `POST /integrations/footbar/webhook?token=<token>` request URL (trace leak f2), or
 * "" when there is none: read from the QUERY only, never a path segment. Footbar offers no
 * signature (checked 1 Dec 2026), so the URL secret stays, but in the query of this sensitive raw
 * endpoint, which Encore never records (the recorded path is `uri.path()`, api/endpoint.rs:724; the
 * payload of a sensitive endpoint is '<redacted>', trace/protocol.rs:262). Any other path than the
 * webhook's own is no token. Repeated parameters are no token (one value only, so no smuggling).
 */
export function webhookQueryToken(url: string | undefined): string {
  const u = new URL(url ?? "/", "http://webhook.local");
  if (u.pathname.replace(/\/$/, "") !== "/integrations/footbar/webhook") return "";
  const values = u.searchParams.getAll(WEBHOOK_TOKEN_PARAM);
  return values.length === 1 ? values[0]! : "";
}

/** What the intake answered; the handler logs `outcome` (and the token slot) only. */
export interface IntakeResult {
  status: 200 | 404;
  outcome: "queued" | "duplicate" | "ignored" | "not_found" | "stale";
  /** Which token slot matched (flag on); "previous" means the rotation is not finished. */
  token?: "current" | "previous";
  /** Why a body was ignored or dropped: field paths or a window verdict, never a body value. */
  reason?: string;
}

/** How the intake runs: the flag's answer and the clock. */
export interface IntakeMode {
  /** `wearables.webhookAuthV2`: rotation pair, minimum length, replay window. */
  authV2: boolean;
  now: number;
}

/** The intake's side effects, injected (the action passes the dedupe table and the queue). */
export interface IntakeEffects {
  /** Records the delivery key; false when it was already recorded (a duplicate or a replay). */
  remember: (idempotencyKey: string) => Promise<boolean>;
  /** Queues the delivery for the worker, which re-fetches the session through the API. */
  enqueue: (event: FootbarWebhookEvent) => Promise<void>;
  /**
   * A delivery dropped as stale (flag on; ACA-2983): counts it on the Footbar user's link rows so
   * the daily reconcile fetches that user's recent sessions. Best effort: a failure is swallowed,
   * the delivery is still acked.
   */
  noteStale?: (event: FootbarWebhookEvent) => Promise<void>;
}

/**
 * The top-level fields a parse failure names, only: zod messages can quote the body's own values,
 * and a nested path can carry a key the sender chose.
 */
const reasonOf = (raw: string): string =>
  raw
    .split("; ")
    .map((issue) => (issue.split(":")[0] ?? "").split(".")[0] ?? "")
    .join(",")
    .slice(0, 120);

/**
 * One delivery: the token, the body, the window (flag on), then dedupe and enqueue. A wrong or
 * unset token is 404 (nothing says the endpoint exists); everything after the token is 200, so
 * Footbar never retries a body we chose to drop.
 */
export async function runIntake(
  presented: string,
  configured: string | null,
  body: string,
  mode: IntakeMode,
  effects: IntakeEffects,
): Promise<IntakeResult> {
  let token: "current" | "previous" | undefined;
  if (mode.authV2) {
    const match = matchWebhookToken(presented, webhookTokensFrom(configured));
    if (match === "none") return { status: 404, outcome: "not_found" };
    token = match;
  } else if (!configured || !safeEqual(presented, configured)) {
    // Flag off: as before ACA-2952, one token compared whole.
    return { status: 404, outcome: "not_found" };
  }
  const parsed = parseWebhook(body);
  if (!parsed.ok)
    return { status: 200, outcome: "ignored", token, reason: reasonOf(parsed.reason) };
  let e = parsed.event;
  if (mode.authV2) {
    const verdict = eventTimeVerdict(e.eventTime, mode.now);
    if (verdict !== "fresh") {
      if (verdict === "stale") await effects.noteStale?.(e).catch(() => undefined);
      return { status: 200, outcome: "stale", token, reason: verdict };
    }
    // One instant, one key: the queued message carries the same key the worker marks done.
    e = { ...e, idempotencyKey: canonicalIdempotencyKey(e.idempotencyKey, e.eventTime) };
  }
  if (!(await effects.remember(e.idempotencyKey)))
    return { status: 200, outcome: "duplicate", token };
  await effects.enqueue(e);
  return { status: 200, outcome: "queued", token };
}
