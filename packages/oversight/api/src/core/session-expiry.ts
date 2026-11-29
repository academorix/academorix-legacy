import type { SessionAuth } from "../contracts/auth";

/*
 * What is left of a session, worked out from what the server said and the device's clock, with no
 * timer: the caller passes "now" (a hook ticks it, a test sets it). The server's clock is the
 * reference: the difference between `auth.serverNow` and the device's clock when the answer
 * arrived is carried forward, so a device with a wrong clock still counts down correctly.
 */

export interface SessionExpiry {
  /** Milliseconds to the idle end, 0 when it has passed. */
  idleMs: number;
  /** Milliseconds to the absolute end, 0 when it has passed. */
  absoluteMs: number;
  /** The nearer of the two: what a countdown shows. */
  remainingMs: number;
  /** Which end is the nearer one (the idle end can be moved; the absolute end cannot). */
  endsBy: "idle" | "absolute";
  /** `expiring` from `warnSeconds` before the end (default 120: "Your session ends in 2 minutes"). */
  state: "active" | "expiring" | "expired";
  /** Whether acting can still help: only an idle end can be moved. */
  canExtend: boolean;
  /** Milliseconds the last step-up still counts, `null` when none does. */
  stepUpMs: number | null;
  /** The last step-up still counts. */
  stepUpFresh: boolean;
}

export interface SessionExpiryOptions {
  warnSeconds?: number;
}

/**
 * @param auth what `getSession` answered
 * @param deviceNow the device's clock now (`Date.now()`)
 * @param receivedAt the device's clock when that answer arrived (react-query's `dataUpdatedAt`)
 */
export function sessionExpiry(
  auth: SessionAuth,
  deviceNow: number,
  receivedAt: number,
  options: SessionExpiryOptions = {},
): SessionExpiry {
  const skew = Date.parse(auth.serverNow) - receivedAt;
  const serverNow = deviceNow + skew;
  const left = (iso: string) => Math.max(0, Date.parse(iso) - serverNow);
  const idleMs = left(auth.idleExpiresAt);
  const absoluteMs = left(auth.expiresAt);
  const remainingMs = Math.min(idleMs, absoluteMs);
  const stepUp = auth.stepUpUntil === null ? 0 : left(auth.stepUpUntil);
  const warn = (options.warnSeconds ?? 120) * 1000;
  return {
    idleMs,
    absoluteMs,
    remainingMs,
    // At a tie the absolute end wins: it is the one nothing can move.
    endsBy: absoluteMs <= idleMs ? "absolute" : "idle",
    state: remainingMs <= 0 ? "expired" : remainingMs <= warn ? "expiring" : "active",
    canExtend: remainingMs > 0 && idleMs < absoluteMs,
    stepUpMs: stepUp > 0 ? stepUp : null,
    stepUpFresh: stepUp > 0,
  };
}
