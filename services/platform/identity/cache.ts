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
