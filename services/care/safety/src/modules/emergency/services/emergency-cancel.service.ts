import { fromPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { iam, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/synthetic-auth";
import { BroadcastRow, type Broadcast } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { SessionNotCancelledWire } from "../../safety/functions/wire.function";

/*
 * The "cancel sessions" step of an emergency alert (review of 29f73639a, M2). It runs after a
 * confirmed delivery, from whichever path sees that first: the request (send), Send again, Close,
 * or the hand-off job. The claim is a lease (`cancel_claimed_at`, CANCEL_LEASE_MS): a concurrent
 * path can't take it while it runs, and a claim that never wrote its result (a crash, a database
 * error) is taken again once the lease is over. Re-running is safe: a session already cancelled
 * with this alert's reason is counted without another write; `cancelSession` is keyed per alert
 * and session. Until `cancel_result` is written
 * the view says `cancelPending` and the console offers "Cancel the sessions".
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
type A = AuthData & { tenantID: string };

/** How long a claim of the cancel step holds before another path may take it again. */
export const CANCEL_LEASE_MS = 5 * 60_000;

/** The row fields that decide whether the cancel step is due. */
type CancelState = Pick<
  Broadcast,
  "cancelSessions" | "sentRecordedAt" | "cancelResult" | "cancelClaimedAt"
>;

/** The sender asked for it, a delivery is confirmed, and it has no result yet. */
export function cancelPending(b: CancelState): boolean {
  return !!b.cancelSessions && !!b.sentRecordedAt && !b.cancelResult;
}

/** Pending, with a claim still inside its lease: another path is cancelling the sessions. */
export function cancelRunning(b: CancelState, now = new Date()): boolean {
  return cancelPending(b) && !!b.cancelClaimedAt && !cancelDue(b, now);
}

/** Pending, and nobody holds the lease on it now. */
export function cancelDue(b: CancelState, now = new Date()): boolean {
  return (
    cancelPending(b) &&
    (!b.cancelClaimedAt || now.getTime() - b.cancelClaimedAt.getTime() > CANCEL_LEASE_MS)
  );
}

/** API error codes whose message is written for people (scheduling's refusals). */
const USER_FACING: ReadonlySet<string> = new Set([
  "invalid_argument",
  "failed_precondition",
  "permission_denied",
  "not_found",
  "already_exists",
  "aborted",
  "out_of_range",
]);

/**
 * Cancel the alert's sessions, best effort per session (a refusal is listed, never thrown). While
 * the academy is read-only or suspended nothing is cancelled — cancelling is a bulk administrative
 * act on the schedule (it releases units, grants make-ups, voids or credits pay-as-you-go
 * orders), outside the safety list; the alert itself always went out — and each session is listed
 * with the reason (`academy_read_only` / `academy_suspended`).
 */
export async function cancelAfterAlert(
  a: A,
  b: { id: string; title: string; eventIds: readonly string[] },
): Promise<{ cancelled: number; notCancelled: SessionNotCancelledWire[] }> {
  const notCancelled: SessionNotCancelledWire[] = [];
  let cancelled = 0;
  for (const eventId of b.eventIds) {
    // With `a`'s own authority (the job has no request around it to borrow one from).
    let s: Awaited<ReturnType<typeof scheduling.sessionInfo>>;
    try {
      s = await scheduling.sessionInfo({ eventId }, { authData: a });
    } catch (e) {
      // A session that no longer exists has nothing to cancel. Anything else (scheduling
      // unavailable, an internal error) is listed, never skipped in silence.
      if ((e as { code?: string }).code === "not_found") continue;
      notCancelled.push(unchecked(a, eventId));
      continue;
    }
    // A crashed run may have cancelled this session before saving the alert's result.
    // Scheduling records the alert title as the reason; don't count unrelated cancellations.
    if (s.event.status === "cancelled" && s.event.cancelReason === b.title.trim()) {
      cancelled += 1;
      continue;
    }
    if (s.event.status !== "scheduled") continue;
    if (a.tenantStatus === "suspended") {
      notCancelled.push({
        eventId: s.event.id,
        reason: "academy_suspended",
        message:
          "The academy is suspended, so this session was not cancelled. Cancel it from the schedule once the academy is active again.",
      });
      continue;
    }
    if (a.tenantReadOnly === true) {
      notCancelled.push({
        eventId: s.event.id,
        reason: "academy_read_only",
        message:
          "The academy is read-only, so this session was not cancelled. Cancel it from the schedule once a plan is active.",
      });
      continue;
    }
    try {
      await scheduling.cancelSession(
        {
          idempotencyKey: `emb-${b.id}-${s.event.id}`.slice(0, 128),
          eventId: s.event.id,
          reason: b.title,
        },
        { authData: a },
      );
      cancelled += 1;
    } catch (e) {
      // Scheduling's own sentence only when it is an answer written for people (a coded 4xx);
      // anything else (internal, unavailable) gets a generic line.
      notCancelled.push({
        eventId: s.event.id,
        reason: "cancel_failed",
        message:
          e instanceof APIError && USER_FACING.has(String(e.code)) && e.message
            ? e.message
            : "This session couldn't be cancelled. Cancel it from the schedule.",
      });
    }
  }
  return { cancelled, notCancelled };
}

/** A session whose state couldn't be read: not cancelled, and staff are told to do it. */
function unchecked(a: A, eventId: string): SessionNotCancelledWire {
  if (a.tenantStatus === "suspended")
    return {
      eventId,
      reason: "academy_suspended",
      message:
        "The academy is suspended, so this session was not cancelled. Cancel it from the schedule once the academy is active again.",
    };
  if (a.tenantReadOnly === true)
    return {
      eventId,
      reason: "academy_read_only",
      message:
        "The academy is read-only, so this session was not cancelled. Cancel it from the schedule once a plan is active.",
    };
  return {
    eventId,
    reason: "cancel_failed",
    message:
      "The schedule couldn't be reached, so this session was not cancelled. Cancel it from the schedule.",
  };
}

/**
 * Claim and run the cancel step if it is due: a confirmed delivery (`sent_recorded_at`), the
 * sender asked for it (`cancel_sessions`), no result yet, and no live claim (a claim older than
 * the lease is taken again). Runs with `a`'s authority. Answers whether this call ran it.
 */
export async function runCancelIfDue(a: A, broadcastId: string): Promise<boolean> {
  const uuid = fromPublicId("emergencyBroadcast", broadcastId);
  const claimed = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE emergency_broadcasts SET cancel_claimed_at = now()
        WHERE id = ? AND tenant_id = ${T} AND sent_recorded_at IS NOT NULL
          AND cancel_sessions AND cancel_result IS NULL
          AND (cancel_claimed_at IS NULL
               OR cancel_claimed_at < now() - (? * interval '1 millisecond'))
        RETURNING id::text AS id`,
      [uuid, CANCEL_LEASE_MS],
    ),
  );
  if (!claimed.length) return false;
  const b = await withTenant(await getOrm(), a, (em) =>
    em.findOneOrFail(BroadcastRow, { id: broadcastId as never }),
  );
  const result = await cancelAfterAlert(a, b);
  // The first result written stands (a run that outlived its lease doesn't overwrite it).
  await withTenant(await getOrm(), a, (em) =>
    em.execute(
      `UPDATE emergency_broadcasts SET cancel_result = ?::jsonb
        WHERE id = ? AND tenant_id = ${T} AND cancel_result IS NULL`,
      [JSON.stringify(result), uuid],
    ),
  );
  return true;
}

/**
 * The job's cancel step: only when it is due (read first, so a job with nothing to cancel never
 * asks iam or tenancy), then with the sender's own grants in this academy and the academy's
 * state now (so read-only / suspended still cancel nothing). If the sender's authority can't be
 * read, the step stays pending and the console offers "Cancel the sessions".
 */
export async function runJobCancel(tenantId: string, broadcastId: string): Promise<boolean> {
  const system = authAs({ tenantID: tenantId, name: "Emergency alert" }) as A;
  const b = await withTenant(await getOrm(), system, (em) =>
    em.findOne(BroadcastRow, { id: broadcastId as never }),
  );
  if (!b || !cancelDue(b)) return false;
  const sender = await senderAuth(tenantId, b);
  return sender ? runCancelIfDue(sender, broadcastId) : false;
}

/** The sender's authority now, or null when it can't be read (logged, value-free). */
async function senderAuth(tenantId: string, b: Pick<Broadcast, "sentBy">): Promise<A | null> {
  try {
    const [resolved, plan] = await Promise.all([
      iam.resolve({ userID: b.sentBy as string, tenantID: tenantId }),
      tenancy.planState({ tenantId }),
    ]);
    return {
      ...authAs({
        tenantID: tenantId,
        userID: b.sentBy as string,
        // No `name`: a member's name never rides in AuthData (ACA-2952); callerName reads it.
        grants: resolved.grants,
        readOnly: plan.readOnly || plan.staffReadOnly === true,
        suspended: plan.suspended === true,
      }),
      // iam's resolved paths: active grants only (`authAs` would take every grant's path,
      // expired and not-yet-started ones included).
      grantedPaths: [...resolved.grantedPaths],
    } as A;
  } catch (e) {
    warn("safety: emergency cancel step left pending", {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}
