import { fromPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { iam, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs } from "../../lib/synthetic-auth";
import { BroadcastRow } from "./entities";
import { getOrm } from "./orm";
import type { SessionNotCancelledWire } from "./wire";

/*
 * The "cancel sessions" step of an emergency alert (review of 29f73639a, M2). It runs once, after
 * a confirmed delivery, from whichever path sees that first: the request (send), Send again,
 * Close, or the hand-off job. The claim is its own column (`cancel_claimed_at`), so a concurrent
 * path can't run it twice and a delivery the job confirms still gets its cancel step. While the
 * claim is open the view says `cancelPending` and the console offers "Cancel the sessions".
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
type A = AuthData & { tenantID: string };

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
    const s = await scheduling.sessionInfo({ eventId }, { authData: a }).catch(() => null);
    if (!s || s.event.status !== "scheduled") continue;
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

/**
 * Claim and run the cancel step if it is due: a confirmed delivery (`sent_recorded_at`), the
 * sender asked for it (`cancel_sessions`), and nobody claimed it yet. Runs with `a`'s authority.
 * Answers whether this call ran it.
 */
export async function runCancelIfDue(a: A, broadcastId: string): Promise<boolean> {
  const uuid = fromPublicId("emergencyBroadcast", broadcastId);
  const claimed = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE emergency_broadcasts SET cancel_claimed_at = now()
        WHERE id = ? AND tenant_id = ${T} AND sent_recorded_at IS NOT NULL
          AND cancel_sessions AND cancel_claimed_at IS NULL
        RETURNING id::text AS id`,
      [uuid],
    ),
  );
  if (!claimed.length) return false;
  const b = await withTenant(await getOrm(), a, (em) =>
    em.findOneOrFail(BroadcastRow, { id: broadcastId as never }),
  );
  const result = await cancelAfterAlert(a, b);
  await withTenant(await getOrm(), a, async (em) => {
    const row = await em.findOneOrFail(BroadcastRow, { id: broadcastId as never });
    row.cancelResult = result;
    await em.flush();
  });
  return true;
}

/**
 * The job's authority for the cancel step: the sender's own grants in this academy and the
 * academy's state now (so read-only / suspended still cancel nothing). Null when it can't be read:
 * the step stays pending and the console offers "Cancel the sessions".
 */
export async function senderAuth(tenantId: string, broadcastId: string): Promise<A | null> {
  try {
    const system = authAs({ tenantID: tenantId, name: "Emergency alert" }) as A;
    const b = await withTenant(await getOrm(), system, (em) =>
      em.findOneOrFail(BroadcastRow, { id: broadcastId as never }),
    );
    const [resolved, plan] = await Promise.all([
      iam.resolve({ userID: b.sentBy as string, tenantID: tenantId }),
      tenancy.planState({ tenantId }),
    ]);
    return authAs({
      tenantID: tenantId,
      userID: b.sentBy as string,
      name: b.sentByName,
      grants: resolved.grants,
      readOnly: plan.readOnly || plan.staffReadOnly === true,
      suspended: plan.suspended === true,
    }) as A;
  } catch (e) {
    warn("safety: emergency cancel step left pending", {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}
