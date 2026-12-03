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
  handoffRequestedAt?: string | null;
  handoffGaveUpAt?: string | null;
  discardedAt?: string | null;
}): AlertState {
  // Discarded only ever applies to an alert nobody was told about (the server refuses otherwise).
  if (b.discardedAt && !b.notifiedAt) return "discarded";
  // Asked for, the job is delivering and nobody is reached yet: "Sending to N" (0 of N), not "Not
  // sent". Once the sweeper gave up it is "Not sent" again (Send again asks afresh).
  if (b.notifiedAt === null && !b.closedAt && b.handoffRequestedAt && !b.handoffGaveUpAt)
    return "sending";
  if (b.notifiedAt === null && !b.closedAt) return "not_sent";
  if (b.closedAt) return "closed";
  // Live for those already told; the rest are still being handed off (or need Send again).
  if (b.notifiedAt && b.handoffCompletedAt === null) return "sending";
  return "sent";
}

/**
 * The roll-call of an alert in groups, in the order staff act on them: asked for help first, then
 * not yet heard from, then safe, then reached another way (staff confirmed it when closing,
 * ACA-2251). Nobody is hidden: every recipient is in exactly one group.
 */
export function rollCallGroups<R extends { ack: { status: string } | null }>(
  recipients: readonly R[],
) {
  return {
    help: recipients.filter((r) => r.ack?.status === "need_help"),
    pending: recipients.filter((r) => !r.ack),
    reached: recipients.filter((r) => r.ack?.status === "reached"),
    safe: recipients.filter(
      (r) => r.ack && r.ack.status !== "need_help" && r.ack.status !== "reached",
    ),
  };
}

/**
 * Recipients the alert could not be delivered to who have not answered (the server's
 * `delivery: "not_delivered"`, ACA-2251): staff confirm each was reached another way before the
 * alert can be closed.
 */
export function notDelivered<R extends { delivery?: "not_delivered" | null }>(
  recipients: readonly R[],
): R[] {
  return recipients.filter((r) => r.delivery === "not_delivered");
}

/** The words key for why it was not delivered; an answer without a reason reads "failed". */
export function notDeliveredReasonKey(reason: "failed" | "no_device" | null | undefined) {
  return reason === "no_device"
    ? ("console.care.safety.emergency.reasonNoDevice" as const)
    : ("console.care.safety.emergency.reasonFailed" as const);
}

/** Close is enabled only once every not-delivered recipient is ticked "reached another way". */
export function allReachedTicked(
  undelivered: readonly { userId: string }[],
  ticked: ReadonlySet<string>,
): boolean {
  return undelivered.every((r) => ticked.has(r.userId));
}

/** The server refused Close: someone it could not reach is not confirmed yet (ACA-2251). */
export function closeNeedsReached(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { errorCode?: unknown }).errorCode === "safety_emergency_close_unconfirmed_undelivered"
  );
}

export type HandoffState = "not_started" | "in_progress" | "done";

/**
 * The hand-off of the alert to its recipients (the server's job that queues a notice for each
 * person): nothing yet, n of N told, or everyone told. Counts come from the server, never guessed.
 */
export function handoffState(b: {
  notifiedAt?: string | null;
  handoffCompletedAt?: string | null;
}): HandoffState {
  // Same reading as alertState: only an explicit null is "nobody told"; an answer without the
  // fields is an older one, where every alert was sent.
  if (b.notifiedAt === null) return "not_started";
  return b.notifiedAt && b.handoffCompletedAt === null ? "in_progress" : "done";
}

/**
 * Safety screens a suspended academy keeps reachable (the server still decides each call): the pages
 * whose acts and reads the server keeps open while suspended (SAFETY_ALWAYS / SAFETY_READ,
 * services/platform/service-kit/read-only.ts). A path opens itself and everything under it, unless
 * `exact`. ACA-3186: registers, the check-in board, the desk's arrivals and pickup, and the visitor
 * log were missing, so a coach could not save a register the server accepts.
 */
const SAFETY_PATHS: readonly { path: string; exact?: boolean }[] = [
  { path: "/health/emergency" },
  { path: "/health/safeguarding" },
  { path: "/health/incidents" },
  { path: "/health/medical" },
  // The server keeps these two reads open while suspended (owner, 2026-11-14): consents, access logs.
  { path: "/health/consents" },
  { path: "/health/access-log" },
  // Marking, saving and correcting a register; check-in by the coach, desk or gate.
  { path: "/attendance/registers" },
  { path: "/attendance/check-in" },
  // The desk's board: arrivals and pickup. Its approvals, the till and day passes stay paused.
  { path: "/front-desk", exact: true },
  // The visitor log: who is on site, signing a visitor in and out, escorts (not a day pass sale).
  { path: "/front-desk/visitors", exact: true },
  { path: "/front-desk/visitors/new", exact: true },
];

/**
 * Safety settings (pickup rules, ratios, the DSL rota) stay closed while suspended: the server
 * refuses set-up and administration; the rules already set keep working at the gate and the desk.
 */
const SAFETY_SETTINGS_PATHS = ["/health/pickup"];

export function isSafetyPath(pathname: string): boolean {
  return SAFETY_PATHS.some(
    ({ path, exact }) => pathname === path || (!exact && pathname.startsWith(`${path}/`)),
  );
}

/** A safety settings page: closed while suspended, with its own state (board SafetyAlwaysSuspended F). */
export function isSafetySettingsPath(pathname: string): boolean {
  return SAFETY_SETTINGS_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
