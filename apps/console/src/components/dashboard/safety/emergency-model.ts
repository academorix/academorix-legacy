import type { SessionNotCancelled } from "@academorix/api";

/*
 * What staff are told after "Send alert" (pure, for the emergency view and its test). The server
 * always sends the alert first; sessions it was asked to cancel but did not come back in
 * `notCancelled` (none are cancelled while the academy has no active plan; scheduling may refuse
 * one). "Sessions cancelled" is said only when nothing came back, otherwise a warning.
 */

export type SentToast =
  | { kind: "success"; sessionsCancelled: number }
  | {
      kind: "warning";
      count: number;
      reasonKey:
        | "console.care.safety.emergency.notCancelledReadOnly"
        | "console.care.safety.emergency.notCancelledSuspended"
        | "console.care.safety.emergency.notCancelledFailed";
    };

export function sentToast(answer: {
  notCancelled?: readonly SessionNotCancelled[];
  sessionsCancelled?: number;
}): SentToast {
  const left = answer.notCancelled ?? [];
  // Say "sessions cancelled" only for sessions the server actually cancelled (review M1).
  if (left.length === 0)
    return { kind: "success", sessionsCancelled: answer.sessionsCancelled ?? 0 };
  return {
    kind: "warning",
    count: left.length,
    reasonKey: left.some((x) => x.reason === "academy_suspended")
      ? "console.care.safety.emergency.notCancelledSuspended"
      : left.some((x) => x.reason === "academy_read_only")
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

export type AlertState = "not_sent" | "sending" | "sent" | "closed" | "discarded";

/**
 * Where an alert stands for staff. `not_sent`: nobody was told (Send again or Discard; coaches
 * and families don't see it). `sending`: live for those told so far, the rest still being handed
 * off ("Sending: n of N", Send again to push the rest). `discarded`: closed before anyone was
 * told. Older answers without these fields were all sent.
 */
export function alertState(b: {
  closedAt: string | null;
  notifiedAt?: string | null;
  handoffCompletedAt?: string | null;
  discardedAt?: string | null;
}): AlertState {
  // Discarded only ever applies to an alert nobody was told about (the server refuses otherwise).
  if (b.discardedAt && !b.notifiedAt) return "discarded";
  if (b.notifiedAt === null && !b.closedAt) return "not_sent";
  if (b.closedAt) return "closed";
  // Live for those already told; the rest are still being handed off (or need Send again).
  if (b.notifiedAt && b.handoffCompletedAt === null) return "sending";
  return "sent";
}
