/*
 * Provider limits (ACA-2242). Every send to an outside provider passes a token bucket for that
 * provider, at the rate the operator set (platform settings `notifications.dispatch.perSecond.*`,
 * defaults from each provider's published limit), and a provider that answers "too many requests"
 * or a server error pauses its bucket: Retry-After when the provider gave one, else 1 s, 2 s, 4 s …
 * up to 30 s; the next success clears it. The row that got the answer takes the domain's normal
 * retry (`recordDelivery`), so nothing is lost and nothing is sent twice.
 *
 * Defaults, from the providers' own documentation (checked 24 Nov 2026):
 *   resend     10 requests / s per team (resend.com/docs/api-reference/rate-limit; 429 + retry-after)
 *   ses        14 messages / s: the usual production starting rate; the real figure is the account's
 *              own quota (sandbox 1 / s), AWS "Managing your Amazon SES sending limits"
 *   expo       600 notifications / s per project (docs.expo.dev, sending notifications;
 *              TOO_MANY_REQUESTS → exponential backoff)
 *   twilio     10 / s: sender throughput is 1 / s (US long code) to 100 / s (short code), and Twilio
 *              queues above it ("Scaling, queueing and latency")
 *   unifonic   10 / s: Unifonic publishes no limit; confirm with Unifonic before raising it
 *   whatsapp   80 messages / s: the WhatsApp Cloud API's default throughput per number
 *
 * In-process: each instance keeps its own buckets, so the limit holds per instance (the dispatch
 * subscriptions run few instances at once; the setting is the per-instance pace).
 */

import { AsyncLocalStorage } from "node:async_hooks";

import { appMeta } from "encore.dev";

export type ProviderKey = "resend" | "ses" | "expo" | "twilio" | "unifonic" | "whatsapp";

export const PROVIDER_RATE_DEFAULTS: Readonly<Record<ProviderKey, number>> = {
  resend: 10,
  ses: 14,
  expo: 600,
  twilio: 10,
  unifonic: 10,
  whatsapp: 80,
};

export const providerRateKey = (p: ProviderKey) => `notifications.dispatch.perSecond.${p}`;

/** Sends at once within one dispatcher run (platform setting; default 20, at most 50). */
export const DISPATCH_CONCURRENCY_KEY = "notifications.dispatch.concurrency";
export const DISPATCH_CONCURRENCY_DEFAULT = 20;

const MAX_PAUSE_MS = 30_000;

interface Bucket {
  /** The time the next token is free (ms since epoch). */
  nextAt: number;
  pausedUntil: number;
  /** Consecutive throttles: the next pause doubles. */
  strikes: number;
}

const buckets = new Map<ProviderKey, Bucket>();
const bucketOf = (p: ProviderKey): Bucket => {
  let b = buckets.get(p);
  if (!b) {
    b = { nextAt: 0, pausedUntil: 0, strikes: 0 };
    buckets.set(p, b);
  }
  return b;
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.());

/** The rate for a provider from the effective settings entries (a bad value = the default). */
export function rateFrom(entries: readonly { key: string; value: unknown }[], p: ProviderKey) {
  const v = entries.find((e) => e.key === providerRateKey(p))?.value;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : PROVIDER_RATE_DEFAULTS[p];
}

/** The concurrency from the effective settings entries (clamped to 1–50). */
export function concurrencyFrom(entries: readonly { key: string; value: unknown }[]): number {
  const v = entries.find((e) => e.key === DISPATCH_CONCURRENCY_KEY)?.value;
  const n = typeof v === "number" && Number.isInteger(v) ? v : DISPATCH_CONCURRENCY_DEFAULT;
  return Math.min(50, Math.max(1, n));
}

/**
 * Wait for a token of `p` at `perSecond` (and for any pause to end). Tokens are spaced evenly:
 * a provider at 10 / s sends one every 100 ms, never a burst that trips its limit.
 */
export async function takeToken(p: ProviderKey, perSecond: number): Promise<void> {
  const b = bucketOf(p);
  const gap = Number.isFinite(perSecond) ? 1000 / perSecond : 0;
  const now = Date.now();
  const at = Math.max(now, b.nextAt, b.pausedUntil);
  b.nextAt = at + gap;
  if (at > now) await sleep(at - now);
}

/*
 * A send never sleeps on a token while it holds a send slot or a database connection (ACA-2242,
 * read-6): the dispatcher takes the provider's token first, outside the slot
 * (`withPrepaidToken`), and the provider call inside uses that token (`takeSendToken`) instead of
 * waiting again. So a provider paused for 30 s holds back only its own sends, never the slots an
 * emergency push needs.
 */
interface Prepaid {
  key: ProviderKey;
  used: boolean;
}
const prepaid = new AsyncLocalStorage<Prepaid>();

/** Run a send whose token for `p` was already taken (null: none taken, the call waits itself). */
export function withPrepaidToken<T>(p: ProviderKey | null, fn: () => Promise<T>): Promise<T> {
  return p ? prepaid.run({ key: p, used: false }, fn) : fn();
}

/** The provider call's token: the one taken before the slot (once), else wait for one here. */
export async function takeSendToken(p: ProviderKey, perSecond: number): Promise<void> {
  const t = prepaid.getStore();
  if (t && t.key === p && !t.used) {
    t.used = true;
    return;
  }
  await takeToken(p, perSecond);
}

/** True while any provider is paused (a 429 / throttle / 5xx answer, Retry-After). */
export function anyProviderPaused(): boolean {
  const now = Date.now();
  for (const b of buckets.values()) if (b.pausedUntil > now) return true;
  return false;
}

/** True for an outcome the provider gave because of load: 429 / throttle / 5xx. */
export function isBackpressure(error: string | null | undefined): boolean {
  if (!error) return false;
  return /(?:^|[^0-9])429(?:[^0-9]|$)|http_5\d\d|rate_limit|too_many|throttl|maxsendrateexceeded|20429|server_error|internal_server_error|service_unavailable/i.test(
    error,
  );
}

/** Record a provider's answer: back-pressure pauses its bucket, anything else clears the strikes. */
export function noteAnswer(
  p: ProviderKey,
  out: { status: string; error?: string },
  retryAfterSeconds?: number | null,
): void {
  const b = bucketOf(p);
  if (out.status !== "sent" && isBackpressure(out.error)) {
    b.strikes += 1;
    const pause =
      retryAfterSeconds && retryAfterSeconds > 0
        ? Math.min(MAX_PAUSE_MS, retryAfterSeconds * 1000)
        : Math.min(MAX_PAUSE_MS, 1000 * 2 ** (b.strikes - 1));
    b.pausedUntil = Math.max(b.pausedUntil, Date.now() + pause);
    return;
  }
  b.strikes = 0;
}

let testRates: Partial<Record<ProviderKey, number>> | null = null;

/**
 * Test hook: pace these providers at these rates (null: none). Under `encore test` providers are
 * fakes and are not paced unless a test asks here, so the suites run at full speed.
 */
export function overrideProviderRates(rates: Partial<Record<ProviderKey, number>> | null): void {
  testRates = rates;
}

/** The pace for `p`: a test's override, none in tests, else the operator's setting. */
export function paceFor(
  p: ProviderKey,
  entries: readonly { key: string; value: unknown }[],
): number {
  if (testRates?.[p]) return testRates[p]!;
  if (appMeta().environment.type === "test") return Number.POSITIVE_INFINITY;
  return rateFrom(entries, p);
}

/** Test hook: forget every bucket. */
export function resetProviderLimits(): void {
  buckets.clear();
}

/** Test hook: how long `p` is paused from now (0 = not paused). */
export function pausedFor(p: ProviderKey): number {
  return Math.max(0, (buckets.get(p)?.pausedUntil ?? 0) - Date.now());
}
