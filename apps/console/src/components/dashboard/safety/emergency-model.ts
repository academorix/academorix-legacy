import type { SessionNotCancelled } from "@academorix/api";

/*
 * What staff are told after "Send alert" (pure, for the emergency view and its test). The server
 * always sends the alert first; sessions it was asked to cancel but did not come back in
 * `notCancelled` (none are cancelled while the academy has no active plan; scheduling may refuse
 * one). "Sessions cancelled" is said only when nothing came back, otherwise a warning.
 */

export type SentToast =
  | { kind: "success"; sessionsCancelled: boolean }
  | {
      kind: "warning";
      count: number;
      reasonKey:
        | "console.care.safety.emergency.notCancelledReadOnly"
        | "console.care.safety.emergency.notCancelledFailed";
    };

export function sentToast(
  answer: { notCancelled?: readonly SessionNotCancelled[] },
  cancelSessions: boolean,
): SentToast {
  const left = answer.notCancelled ?? [];
  if (left.length === 0) return { kind: "success", sessionsCancelled: cancelSessions };
  return {
    kind: "warning",
    count: left.length,
    reasonKey: left.some((x) => x.reason === "academy_read_only")
      ? "console.care.safety.emergency.notCancelledReadOnly"
      : "console.care.safety.emergency.notCancelledFailed",
  };
}

/**
 * The server's answer when the alert itself did not go out (`safety_alert_not_sent`): the console
 * shows a danger toast "The alert was not sent. Try again." and keeps the form, so a retry sends it
 * with the same idempotency key (the stored broadcast, one notice per recipient).
 */
export function alertNotSent(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { errorCode?: unknown }).errorCode === "safety_alert_not_sent"
  );
}
