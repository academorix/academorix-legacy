/*
 * The operator session policy, as a pure rule (no Encore, no clock, no storage — unit-tested
 * directly). identity/operator-session.ts feeds it the session row, the cache marks and the
 * platform-scope settings.
 *
 * An operator must not ride the 30-day member session. For a roster member's session, operator
 * authority lasts only while BOTH hold:
 *
 *   maximum age   the session was created less than `maxAgeMs` ago (default 12 hours). Past it
 *                 the state is `expired`: the only way back is a new sign-in.
 *   idle timeout  something proved the operator was there less than `idleMs` ago (default 30
 *                 minutes): the last request this session made while unlocked (`seenAt`), the
 *                 last second factor it proved (`secondFactorAt`), or its creation. Past it — or
 *                 once the Ops app locked the session itself (`lockedAt`) — the state is `idle`,
 *                 and only a second factor proved AFTER the lock or the silence unlocks it.
 *
 * Fails closed: a session with no usable creation time is `expired`; a lost `seenAt` (cache
 * evicted or down) leaves only the factor and creation times, so the session locks.
 */

export interface OperatorSessionPolicy {
  maxAgeMs: number;
  idleMs: number;
}

export interface OperatorSessionFacts {
  /** When the session row was created (ms); null / NaN = unknown. */
  createdAt: number | null;
  /** When the session last proved a second factor (ms); null = never. */
  secondFactorAt: number | null;
  /** The last request the session made while unlocked (ms); null = none recorded. */
  seenAt: number | null;
  /** When the Ops app locked the session (ms); null = it did not. */
  lockedAt: number | null;
}

export type OperatorSessionState = "active" | "idle" | "expired";

export function operatorSessionState(
  f: OperatorSessionFacts,
  p: OperatorSessionPolicy,
  now: number,
): OperatorSessionState {
  const created = f.createdAt;
  if (created === null || !Number.isFinite(created)) return "expired";
  if (now - created > p.maxAgeMs) return "expired";
  // A factor stamped in the future is not trusted (a minute of clock skew is).
  const proof =
    f.secondFactorAt !== null &&
    Number.isFinite(f.secondFactorAt) &&
    f.secondFactorAt <= now + 60_000
      ? f.secondFactorAt
      : null;
  if (f.lockedAt !== null && !(proof !== null && proof > f.lockedAt)) return "idle";
  const anchor = Math.max(created, proof ?? 0, f.seenAt ?? 0);
  return now - anchor > p.idleMs ? "idle" : "active";
}

/** Safe bounds: a stored value outside them (or of the wrong type) reads as the default. */
export function boundedInt(v: unknown, b: { default: number; min: number; max: number }): number {
  return typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max ? v : b.default;
}
