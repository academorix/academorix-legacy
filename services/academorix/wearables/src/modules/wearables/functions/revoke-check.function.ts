// Academorix file contract:
// Purpose: The Footbar revoke check, pure: a webhook "authorized: false" claim purges a connection only after the Footbar API refuses the stored token (401 or invalid_grant); unreachable means check pending and a bounded retry, a valid token means the claim is refused (ACA-2981, flag wearables.webhookAuthV2).
// Boundary: what revoke-check.function declares and nothing the rest of the wearables module owns; no Encore, no database (footbar-webhook.action hands in the effects).
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  createFootbarClient,
  createTokenManager,
  FootbarHttpError,
  FootbarOAuthError,
  FootbarParseError,
  FootbarReconnectRequired,
  refreshTokens,
  type ConnectionLock,
  type FetchLike,
  type StoredTokens,
} from "@academorix/footbar";

/*
 * A forged revoke (ACA-2981, F1 of the ACA-2952 verify; HIGH, behind `wearables.webhookAuthV2`).
 *
 * Footbar does not sign its webhook deliveries, so anyone holding the path token could send
 * `authorized: "false"` and, before this, the worker revoked the connection and purged its tokens
 * on the body's word. With the flag on, the claim is only a hint, checked against Footbar itself:
 *
 *   1. Probe: ONE read-only API call with the connection's stored token, `GET /v1/session/list/`
 *      (page 1; the response is discarded). Through a token manager on the same store and the
 *      same cross-instance advisory lock as every other call, so it refreshes only when the stored
 *      access token is near expiry or the GET answered 401, exactly as a normal call would, and
 *      never burns a refresh token a real refresh is using (the store is re-read inside the lock).
 *      No 429 / 503 back-off inside the probe. The GET has `REVOKE_PROBE_TIMEOUT_MS`; a refresh is
 *      never aborted (an aborted refresh Footbar already rotated would lose the one-time refresh
 *      token, and the next probe would read `invalid_grant` and purge on a forged claim): the probe
 *      stops waiting at its overall bound and the refresh finishes and saves inside the lock.
 *   2. Footbar answers 401 to the GET (after the one forced refresh) or the refresh answers
 *      `invalid_grant`: the revoke is real. A token endpoint failing with no OAuth error (a 401 or
 *      5xx without `{"error": ...}`, say a rotated client secret) is not proof: unreachable. Purge (as before: status revoked, tokens null, user row deleted, the
 *      "revoked" event and the audit line), unless the connection was reconnected after the check
 *      began.
 *   3. Footbar answers 2xx (even a body we can't parse: the token was accepted): the claim is
 *      refused. The connection and its tokens stay; "revoke claim refused" is logged with ids
 *      only and counted on the sender's network as a path-token miss (the abuse rule). A new claim
 *      on that connection within `REVOKE_CLAIM_COOLDOWN_MS` is refused without a second probe.
 *   4. Anything else (timeout, network error, 5xx, 429, 403, the weekly request budget spent):
 *      NOTHING is purged. The connection is marked "check pending" (`connections.revoke_check`)
 *      and the worker throws, so the `wearables-webhook-worker` subscription redelivers the
 *      delivery on its declared retry policy (min back-off 30 s, doubling, capped at 10 min, at
 *      most 5 retries). Schedule: the first probe at delivery, then up to 4 more on the
 *      redeliveries (about +30 s, +1 min, +2 min, +4 min). After `REVOKE_CHECK_MAX_ATTEMPTS`
 *      unreachable probes the check gives up: pending is cleared, the connection and its tokens
 *      stay, and the worker stops throwing (below the subscription's own limit of 6 deliveries,
 *      so a check never ends in the dead-letter queue). A revoke that was real is then caught by
 *      the next API call, whose refresh answers invalid_grant (`markNeedsReconnect`).
 *   5. One check at a time per connection: a pending check belongs to the delivery that started
 *      it (its redeliveries continue it); another delivery's claim meanwhile does nothing, unless
 *      the pending mark is older than `REVOKE_CHECK_STALE_MS` (its delivery died), then it takes
 *      over. The claim on the mark is a compare-and-set, so two deliveries never probe at once.
 *
 * With the flag off the worker purges on the claim, as before ACA-2981.
 * Nothing here logs: the caller logs ids and outcomes only, never a token or a body value.
 */

/** The probes one revoke claim may spend while Footbar is unreachable (then it gives up). */
export const REVOKE_CHECK_MAX_ATTEMPTS = 5;

/** Each probe request's timeout (a refresh plus a GET at most, see `probeStoredToken`). */
export const REVOKE_PROBE_TIMEOUT_MS = 10_000;

/** After Footbar said the token is valid, a new claim on that connection is refused unprobed. */
export const REVOKE_CLAIM_COOLDOWN_MS = 10 * 60_000;

/** A pending mark not touched for this long belongs to a delivery that died: take it over. */
export const REVOKE_CHECK_STALE_MS = 30 * 60_000;

/** What Footbar said about the stored token. */
export type RevokeProbeAnswer =
  /** 401 with the stored (or just refreshed) token, or the refresh answered invalid_grant. */
  | "revoked"
  /** A 2xx: the token works, the claim is false. */
  | "valid"
  /** No answer we can trust: timeout, network error, 5xx, 429, 403, budget spent. */
  | "unreachable"
  /** The connection holds no token to check (already purged or flagged elsewhere). */
  | "no_token";

/** The connection's revoke-check mark (`connections.revoke_check`, jsonb). */
export interface RevokeCheckMark {
  /** pending: Footbar unreachable, retrying; refused: Footbar said valid; gave_up: retries spent. */
  state: "pending" | "refused" | "gave_up";
  /** The delivery (idempotency key) that owns the check. */
  key: string;
  /** Probes spent by that delivery. */
  attempts: number;
  /** ISO time of the last change. */
  at: string;
}

/** What one claim came to, per connection (logged with the ids). */
export type RevokeClaimOutcome =
  /** Footbar confirmed the revoke: purged. */
  | "purged"
  /** Footbar confirmed, but the connection was reconnected after the check began: kept. */
  | "superseded"
  /** Footbar said the token is valid: kept; counted as abuse. */
  | "refused"
  /** Refused within the cooldown of an earlier "valid" answer, unprobed: kept; counted as abuse. */
  | "refused_cooldown"
  /** Footbar unreachable: kept, marked pending; the worker throws so the delivery is retried. */
  | "pending"
  /** Unreachable after `REVOKE_CHECK_MAX_ATTEMPTS` probes: kept, pending cleared, no retry. */
  | "gave_up"
  /** Another delivery's check is running on this connection: nothing. */
  | "in_progress"
  /** No stored token: nothing to check or purge. */
  | "no_token";

/** The claim's side effects, injected (the action passes the connection row, the probe and the purge). */
export interface RevokeClaimEffects {
  now: () => number;
  /** The connection's mark, or null. */
  readMark: () => Promise<RevokeCheckMark | null>;
  /** Compare-and-set of the mark: false when it is no longer `expected` (another delivery moved it). */
  swapMark: (expected: RevokeCheckMark | null, next: RevokeCheckMark | null) => Promise<boolean>;
  /** One probe of the stored token (`probeStoredToken`, budget checked by the caller). */
  probe: () => Promise<RevokeProbeAnswer>;
  /**
   * The purge, as before ACA-2981; it also clears the mark. False when the connection was
   * reconnected after `checkStartedAt` (nothing purged).
   */
  purge: (checkStartedAt: Date) => Promise<boolean>;
  /** A refused claim: log it with ids only and count it toward the abuse rule. */
  refused: (reason: "token_valid" | "cooldown") => Promise<void>;
}

const age = (mark: RevokeCheckMark, now: number) => now - Date.parse(mark.at);

/**
 * One delivery's revoke claim on one connection (`key` = the delivery's idempotency key). The
 * caller throws after the fan-out when any connection came back "pending", so the delivery is
 * redelivered and this runs again with the same key.
 */
export async function runRevokeClaim(
  key: string,
  fx: RevokeClaimEffects,
): Promise<RevokeClaimOutcome> {
  const start = fx.now();
  const mark = await fx.readMark();
  if (mark?.state === "refused" && age(mark, start) < REVOKE_CLAIM_COOLDOWN_MS) {
    // The same delivery again (redelivered for another academy's pending check): counted once.
    if (mark.key === key) return "refused";
    await fx.refused("cooldown");
    return "refused_cooldown";
  }
  // This delivery already gave up on this connection (redelivered for another academy): done.
  if (mark?.state === "gave_up" && mark.key === key) return "gave_up";
  const mine = mark?.state === "pending" && mark.key === key;
  if (mark?.state === "pending" && !mine && age(mark, start) < REVOKE_CHECK_STALE_MS)
    return "in_progress";
  const attempt = mine ? mark.attempts + 1 : 1;
  const at = (ms: number) => new Date(ms).toISOString();
  // Claim the check before the probe, so a parallel delivery sees it and does not probe too.
  const claim: RevokeCheckMark = { state: "pending", key, attempts: attempt - 1, at: at(start) };
  if (!(await fx.swapMark(mark, claim))) return "in_progress";

  const answer = await fx.probe();
  const done = (next: RevokeCheckMark | null) => fx.swapMark(claim, next);
  switch (answer) {
    case "revoked":
      if (await fx.purge(new Date(start))) return "purged";
      await done(null);
      return "superseded";
    case "valid":
      await done({ state: "refused", key, attempts: attempt, at: at(fx.now()) });
      await fx.refused("token_valid");
      return "refused";
    case "no_token":
      await done(null);
      return "no_token";
    case "unreachable":
    default:
      if (attempt >= REVOKE_CHECK_MAX_ATTEMPTS) {
        await done({ state: "gave_up", key, attempts: attempt, at: at(fx.now()) });
        return "gave_up";
      }
      await done({ state: "pending", key, attempts: attempt, at: at(fx.now()) });
      return "pending";
  }
}

/**
 * What a revoke step does: flag off, the purge on the claim's word, as before ACA-2981; flag on,
 * Footbar is asked first (`runRevokeClaim`).
 */
export const revokeStepMode = (authV2: boolean): "purge_on_claim" | "check_with_footbar" =>
  authV2 ? "check_with_footbar" : "purge_on_claim";

/** A delivery with any of these outcomes is redelivered (the worker throws). */
export const retryRevokeClaim = (o: RevokeClaimOutcome): boolean => o === "pending";

/** Whether a claim outcome counts as a refused (forged or stale) revoke. */
export const refusedRevokeClaim = (o: RevokeClaimOutcome): boolean =>
  o === "refused" || o === "refused_cooldown";

// --- the probe ----------------------------------------------------------------------------------

/** What the probe needs: the connection's token store (read + save) and Footbar's wiring. */
export interface ProbeWiring {
  connectionId: string;
  /** The stored tokens (null = none, or the connection is not live). */
  readTokens: () => Promise<StoredTokens | null>;
  /** Persist rotated tokens; durable before it resolves (the old refresh token is dead). */
  saveTokens: (tokens: StoredTokens) => Promise<void>;
  /** The cross-instance lock every refresh of this connection takes. */
  lock: ConnectionLock;
  fetch: FetchLike;
  baseUrl?: string;
  clientId: string;
  clientSecret?: string;
  /** Called once per request that reaches the API (the weekly meter). */
  onRequest?: () => void | Promise<void>;
  /** Per request; defaults to `REVOKE_PROBE_TIMEOUT_MS`. */
  timeoutMs?: number;
}

/** Rejects after `ms` (the probe's overall bound, above the per-request timeouts). */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("revoke probe timed out")), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/**
 * The token endpoint failed with no OAuth error body (a 401, 5xx, ... without `{"error": ...}`).
 * It answers about our client as much as about the stored token (a rotated or misconfigured
 * client secret, a proxy), so it never proves a revoke: only `invalid_grant` does (ACA-2981 g2).
 */
export class ProbeRefreshUnanswered extends Error {
  constructor(readonly status: number) {
    super(`Footbar token endpoint answered ${status} with no OAuth error`);
    this.name = "ProbeRefreshUnanswered";
  }
}

/** Footbar's answer from what the probe threw (`invalidGrant`: the refresh said so). */
export function classifyProbeError(e: unknown, invalidGrant: boolean): RevokeProbeAnswer {
  if (invalidGrant) return "revoked";
  // Before the HTTP check: a token-endpoint 401 is about the client, not the stored token.
  if (e instanceof ProbeRefreshUnanswered) return "unreachable";
  if (e instanceof FootbarOAuthError)
    return e.error === "invalid_grant" ? "revoked" : "unreachable";
  if (e instanceof FootbarHttpError) return e.status === 401 ? "revoked" : "unreachable";
  // A 2xx whose body we could not parse: the token was accepted.
  if (e instanceof FootbarParseError) return "valid";
  // No token in the store (and no invalid_grant): someone else purged or flagged it meanwhile.
  if (e instanceof FootbarReconnectRequired) return "no_token";
  return "unreachable";
}

/**
 * One read-only call with the stored token (`GET /v1/session/list/`, page 1, response dropped).
 * The token manager refreshes once when the access token is near expiry or the GET answered 401;
 * its `invalid_grant` path is caught here (nothing is flagged or purged by the probe itself: the
 * claim decides). Only the GET carries the per-request timeout: the refresh runs to its end like a
 * normal refresh (and saves the rotated tokens) even after the probe stopped waiting. Never throws.
 */
export async function probeStoredToken(w: ProbeWiring): Promise<RevokeProbeAnswer> {
  const timeoutMs = w.timeoutMs ?? REVOKE_PROBE_TIMEOUT_MS;
  let invalidGrant = false;
  try {
    if (!(await w.readTokens())) return "no_token";
    const timed: FetchLike = (input, init) =>
      w.fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const tm = createTokenManager({
      store: {
        get: async () => w.readTokens(),
        save: async (_id, t) => w.saveTokens(t),
        markNeedsReconnect: async () => {
          invalidGrant = true;
        },
      },
      lock: w.lock,
      // Never aborted (see the header), and a non-OAuth failure is not a revoke.
      refresh: (refreshToken) =>
        refreshTokens({
          fetch: w.fetch,
          clientId: w.clientId,
          clientSecret: w.clientSecret,
          refreshToken,
          baseUrl: w.baseUrl,
        }).catch((e: unknown) => {
          if (e instanceof FootbarHttpError) throw new ProbeRefreshUnanswered(e.status);
          throw e;
        }),
    });
    const client = createFootbarClient({
      fetch: timed,
      baseUrl: w.baseUrl,
      getAccessToken: (o) =>
        o?.stale ? tm.invalidate(w.connectionId, o.stale) : tm.getAccessToken(w.connectionId),
      onRequest: async () => {
        await w.onRequest?.();
      },
      retry: { maxAttempts: 1 },
    });
    // A refresh and a GET at most, plus slack for the lock; a refresh still running finishes.
    await within(client.sessions(1), timeoutMs * 3);
    return "valid";
  } catch (e) {
    return classifyProbeError(e, invalidGrant);
  }
}
