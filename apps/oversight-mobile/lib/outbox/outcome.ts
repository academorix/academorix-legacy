import { isApiError, isCancelled, isNetworkError } from "@academorix/oversight-api";

/*
 * What a failed send means for the outbox, in one place:
 *
 *   done       the record is already in the state the item asked for (a visit already started, already
 *              paused, not paused for a resume): it counts as sent
 *   offline    no answer from the server at all: the item waits for the network and spends no try
 *   retry      the server answered and may take it later: resting (`unavailable`), a rate limit (with
 *              its wait), a conflict a key does not cover (`aborted`), a signed link or a scan to wait
 *              for, or anything that is not the contract's own error
 *   pause      the whole outbox waits for the person: the session ended, or a second factor / fresh
 *              step-up is asked for. Nothing is spent, nothing is lost
 *   final      refused for good: the item is kept as failed with the refusal's word, and the
 *              record's later items wait behind it until it is retried or discarded
 *   cancelled  the outbox stopped the send (the app went away): not a failure
 */

export type SendOutcome =
  | { kind: "done" }
  | { kind: "offline" }
  | { kind: "retry"; reason: string; retryAfterSeconds?: number }
  | { kind: "pause"; why: "session" | "step_up" }
  | { kind: "final"; reason: string }
  | { kind: "cancelled" };

const STEP_UP_REASONS = new Set(["reauth_required", "second_factor_required"]);
const WAIT_REASONS = new Set(["expired", "scan_pending"]);
/** Refusals that say the record is already as the item wanted it (the inspector app's own three). */
const DONE_REASONS = new Set(["already_started", "already_paused", "not_paused"]);

export function classifySendError(error: unknown): SendOutcome {
  if (isCancelled(error)) return { kind: "cancelled" };
  if (isNetworkError(error)) return { kind: "offline" };
  if (!isApiError(error)) return { kind: "retry", reason: "server" };
  const reason = error.reason;
  if (reason !== undefined && STEP_UP_REASONS.has(reason)) return { kind: "pause", why: "step_up" };
  switch (error.code) {
    case "unauthenticated":
      return { kind: "pause", why: "session" };
    case "unavailable":
    case "resource_exhausted":
      return {
        kind: "retry",
        reason: error.code === "unavailable" ? "unavailable" : "rate_limited",
        ...(error.retryAfterSeconds !== undefined && error.retryAfterSeconds > 0
          ? { retryAfterSeconds: error.retryAfterSeconds }
          : {}),
      };
    case "aborted":
      return { kind: "retry", reason: "conflict" };
    case "failed_precondition":
      if (reason !== undefined && DONE_REASONS.has(reason)) return { kind: "done" };
      if (reason !== undefined && WAIT_REASONS.has(reason)) return { kind: "retry", reason };
      return { kind: "final", reason: reason ?? "refused" };
    case "not_found":
      return { kind: "final", reason: "gone" };
    case "permission_denied":
      return { kind: "final", reason: reason ?? "permission_denied" };
    case "invalid_argument":
      return { kind: "final", reason: reason ?? "invalid" };
    default:
      return { kind: "retry", reason: "server" };
  }
}
