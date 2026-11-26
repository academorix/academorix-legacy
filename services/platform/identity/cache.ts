import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "identity/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Public identity counters (hashed keys, see lib/rate-limit.ts): sign-up, resend, password
 * reset and policy, identifier lookup, and Better Auth's own `/auth/*` limiter
 * (auth-rate-limit.ts). Each rule has its own bucket.
 */
export const signupAttempts = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "identity/signup/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

/**
 * The per-user send-otp caps (ACA-2221, auth-rate-limit.ts `PHONE_SEND_USER_LIMITS`): hashed user id (and user id +
 * number for the per-day "seen" mark), never a raw number. Its own keyspace because the longest window is a day:
 * `signupAttempts` expires its keys after 2 hours, which would reset a daily count.
 */
export const phoneSendUserAttempts = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "identity/phone-send-user/:bucket/:key/:window",
  defaultExpiry: expireInHours(26),
});

/**
 * The typed sign-in code's rolling 24-hour cap per address (auth-rate-limit.ts `CODE_TRIES_PER_DAY`, ACA-2246): hashed
 * keys. Its own keyspace, kept for the current AND the previous 24-hour window the rolling estimate reads (48 h plus a
 * margin), lead verdict Z8: in `signupAttempts` (2 hours) the day's count would be forgotten after two hours.
 */
export const CODE_TRIES_DAILY_KEEP_HOURS = 50;

export const codeTriesDaily = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "identity/code-day/:bucket/:key/:window",
  defaultExpiry: expireInHours(CODE_TRIES_DAILY_KEEP_HOURS),
});

/**
 * Previews only (row 14.25): the fake Twilio Verify's pending phone codes (phone-verify.ts).
 * Keyed by the SHA-256 of the number; holds the SHA-256 of number + code, never the code itself.
 */
export const previewPhoneCodes = new StructKeyspace<
  { phone: string },
  { codeHash: string; attempts: number }
>(cluster, {
  keyPattern: "identity/preview-phone/:phone",
  defaultExpiry: expireInMinutes(10),
});

/**
 * The operator session policy's per-session activity mark (operator-session.ts): when the session
 * last made a request while unlocked. Kept a little longer than the longest operator session
 * (24 h); a lost entry leaves only the factor and creation times, so the session locks.
 */
export const operatorSessionMarks = new StructKeyspace<
  { session: string },
  { seenAt: number | null }
>(cluster, {
  keyPattern: "identity/operator-session/:session",
  defaultExpiry: expireInHours(26),
});

/**
 * When the Ops app locked the session (POST /identity/me/operator-session/lock). Its own key, so
 * the activity mark above can never overwrite a lock set at the same moment. Only a lock writes
 * it; a later second factor supersedes it (operator-session-rule.ts), nothing clears it.
 */
export const operatorSessionLocks = new StructKeyspace<{ session: string }, { lockedAt: number }>(
  cluster,
  {
    keyPattern: "identity/operator-session-lock/:session",
    defaultExpiry: expireInHours(26),
  },
);
