import { isCancelledLike, isNetworkLike, requestIdOfError } from "./error-view.function.ts";

/*
 * What a failed send means for the outbox, in one place and with no React (the node test runs this file
 * as it is; an error is read by its shape, as `error-view.ts` does):
 *
 *   done      the server already has it (`already_started`: the visit was started, which is what the
 *             item wanted): the item counts as sent
 *   retry     it did not get through and may on another try: no network, a server that is resting
 *             (`unavailable`), a rate limit (with its wait), the file still being scanned, any error that
 *             is not the contract's own. A try with no network spends no try (`offline`)
 *   pause     the whole queue waits for the person: the session ended (`unauthenticated`), or the
 *             authority wants a second factor / a fresh proof (`step_up`). Nothing is spent, nothing is lost
 *   final     the server refused it for good (`reason` is a stable word the Outbox words). The item is
 *             kept as failed: the person retries or discards it
 *   cancelled the caller stopped it (the engine stopped): not a failure
 */

export type SendOutcome =
  | { kind: "done" }
  | { kind: "cancelled" }
  | {
      kind: "retry";
      reason: string;
      offline: boolean;
      retryAfterSeconds?: number;
      requestId?: string;
    }
  | { kind: "pause"; why: "session" | "step_up"; requestId?: string }
  | { kind: "final"; reason: string; requestId?: string };

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  details?: unknown;
  retryAfterSeconds?: unknown;
}

const asError = (e: unknown): ErrorLike | null =>
  typeof e === "object" && e !== null ? (e as ErrorLike) : null;

const reasonOf = (e: ErrorLike): string | undefined => {
  if (typeof e.reason === "string" && e.reason) return e.reason;
  if (Array.isArray(e.details))
    for (const d of e.details as { reason?: unknown }[])
      if (typeof d?.reason === "string" && d.reason) return d.reason;
  return undefined;
};

export function classifySendError(
  error: unknown,
  /** What the item was doing, for the refusals that mean "already done". */
  kind?: string,
): SendOutcome {
  if (isCancelledLike(error)) return { kind: "cancelled" };
  if (isNetworkLike(error)) return { kind: "retry", reason: "network", offline: true };
  const e = asError(error);
  const requestId = requestIdOfError(error);
  if (!e || typeof e.code !== "string") return { kind: "retry", reason: "server", offline: false };
  const reason = reasonOf(e);
  if (reason === "second_factor_required" || reason === "reauth_required")
    return { kind: "pause", why: "step_up", ...(requestId ? { requestId } : {}) };
  switch (e.code) {
    case "unauthenticated":
      return { kind: "pause", why: "session", ...(requestId ? { requestId } : {}) };
    case "resource_exhausted":
    case "unavailable": {
      const wait =
        typeof e.retryAfterSeconds === "number" && e.retryAfterSeconds > 0
          ? e.retryAfterSeconds
          : undefined;
      return {
        kind: "retry",
        reason: e.code === "unavailable" ? "unavailable" : "rate_limited",
        offline: false,
        ...(wait !== undefined ? { retryAfterSeconds: wait } : {}),
        ...(requestId ? { requestId } : {}),
      };
    }
    case "aborted":
      // A conflicting write that a key does not cover: another try reads the visit again.
      return {
        kind: "retry",
        reason: "conflict",
        offline: false,
        ...(requestId ? { requestId } : {}),
      };
    case "failed_precondition":
      if (reason === "already_started" && kind === "start") return { kind: "done" };
      // The visit is already paused (or already running): what the press wanted is the state it is in.
      if (reason === "already_paused" && kind === "pause") return { kind: "done" };
      if (reason === "not_paused" && kind === "resume") return { kind: "done" };
      // A signed upload link that ran out: the upload starts again.
      if (reason === "expired") return { kind: "retry", reason: "expired", offline: false };
      if (reason === "scan_pending")
        return { kind: "retry", reason: "scan_pending", offline: false, retryAfterSeconds: 3 };
      return { kind: "final", reason: reason ?? "refused", ...(requestId ? { requestId } : {}) };
    case "not_found":
      // The visit is not the caller's any more (cancelled, or given to another inspector).
      return { kind: "final", reason: "visit_gone", ...(requestId ? { requestId } : {}) };
    case "permission_denied":
      // A stamp whose proof does not match says so in its own word (the device or the key is not the one bound).
      return {
        kind: "final",
        reason: reason === "assertion_invalid" ? reason : "permission_denied",
        ...(requestId ? { requestId } : {}),
      };
    case "invalid_argument":
      return { kind: "final", reason: reason ?? "invalid", ...(requestId ? { requestId } : {}) };
    default:
      return {
        kind: "retry",
        reason: "server",
        offline: false,
        ...(requestId ? { requestId } : {}),
      };
  }
}
