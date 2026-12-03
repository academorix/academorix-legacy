import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "#lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "#lib/idempotency";
import type { RateLimitKey } from "#lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "identity/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Public identity counters (hashed keys, see platform/service-kit/rate-limit.ts): sign-up, resend, password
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
 * The code emailed for a step-up (step-up.ts): a keyed HMAC of user + session + code (never the code),
 * the wrong guesses so far, when it was sent and the session that asked for it (only that session can
 * confirm it). One live code per member; another session of the member cannot replace it while it
 * lives (`identity_step_up_code_waiting_elsewhere`), only the session that asked can ask again.
 */
export const stepUpCodes = new StructKeyspace<
  { user: string },
  { codeHash: string; attempts: number; sentAt: number; session: string; ttlMinutes?: number }
>(cluster, {
  keyPattern: "identity/step-up-code/:user",
  // The longest a platform setting allows (identity.stepUp.codeMinutes, 5 to 15): the code's own
  // `ttlMinutes` and `sentAt` decide when it dies, this only bounds how long the entry may live.
  defaultExpiry: expireInMinutes(15),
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

/**
 * When a member session was locked (session-lock.ts; the console's Lock, its idle timer, or Ops's
 * lock). A later second factor on the same session supersedes it (session-lock-rule.ts); nothing
 * clears it. Kept as long as the longest member session lives (30 days, plus a day).
 */
export const memberSessionLocks = new StructKeyspace<{ session: string }, { lockedAt: number }>(
  cluster,
  {
    keyPattern: "identity/session-lock/:session",
    defaultExpiry: expireInHours(31 * 24),
  },
);

/**
 * The challenge of a passkey step-up on the existing session (step-up-passkey.ts): one per
 * session, single use, answered within 5 minutes (the entry lives a little longer).
 */
export const passkeyStepUpChallenges = new StructKeyspace<
  { session: string },
  { challenge: string; issuedAt: number }
>(cluster, {
  keyPattern: "identity/step-up-passkey/:session",
  defaultExpiry: expireInMinutes(10),
});

/**
 * The session's latest "Confirm it's you" proof (ACA-3565): when the step-up endpoints stamped it
 * (ms) and with which factor. Only the step-up endpoints write it (step-up.ts `stampSecondFactor`),
 * so a sign-in never counts as a confirmation for a policy act. Kept as long as the longest window
 * any act may have (an hour), plus a minute.
 */
export const stepUpProofs = new StructKeyspace<{ session: string }, { at: number; factor: string }>(
  cluster,
  {
    keyPattern: "identity/step-up-proof/:session",
    defaultExpiry: expireInMinutes(61),
  },
);

/**
 * What a step-up proof was used for (ACA-3565, each kind of change its own window): the first kind
 * of change that used proof `proof` (its stamp in ms, as text) of `session`, and whether that use
 * spent it ("Every time"). Written once (`setIfNotExists`), never changed; it dies with the proof.
 */
export const stepUpClaims = new StructKeyspace<
  { session: string; proof: string },
  { act: string; single: boolean }
>(cluster, {
  keyPattern: "identity/step-up-claim/:session/:proof",
  defaultExpiry: expireInMinutes(61),
});

/**
 * Passkey ceremonies the server started for someone with no session yet (ACA-2765): the SHA-256 of
 * each sign-in challenge it issued (Better Auth's browser options, the app's native options). A
 * signed-out page may report its failed ceremony only with one of these (passkey-client-report.ts),
 * once; nothing else is kept (never the challenge itself, who asked or from where).
 */
export const passkeyReportChallenges = new StructKeyspace<{ hash: string }, { issuedAt: number }>(
  cluster,
  {
    keyPattern: "identity/passkey-report/:hash",
    defaultExpiry: expireInMinutes(10),
  },
);
