import { fromPublicId, withTenant } from "@academorix/db";
import { emergencyAlertIntents } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { coded, withCode } from "../../lib/errors";
import { authAs } from "../../lib/synthetic-auth";
import { recordAudit } from "./audit-publish";
import {
  emitIntentsOrThrow,
  INTENTS_FIRST_CHUNK,
  INTENTS_PER_HANDOFF,
  iso,
  publishAlert,
} from "./core";
import { BroadcastRow, RecipientRow } from "./entities";
import { runJobCancel } from "./emergency-cancel";
import { emergencyHandoff, type EmergencyHandoffV1 } from "./events";
import { getOrm } from "./orm";

/*
 * The emergency alert hand-off (reviews of 731d34208 and de33507fa). A stored broadcast's
 * recipients go to notifications in recipient order, in chunks of 500 (the first chunk of a new alert,
 * handed off by the request, is 50: INTENTS_FIRST_CHUNK), each chunk keyed per
 * broadcast and recipient (so a repeat sends nobody anything twice):
 *
 *   - the request (send, Send again) hands off the FIRST chunk itself, so the alert is live at
 *     once and the caller's own authority runs the "cancel sessions" step; the rest goes to the
 *     `emergency-handoff` job, which carries on from `handed_off` and throws while recipients are
 *     left, so Pub/Sub retries it until done; closing the alert stops it;
 *   - `notified_at` (live for coaches and families, no longer discardable) is set by the first
 *     confirmed chunk, or after a failed attempt when notifications holds any alert of the chunk
 *     that was being handed off; if that can't be checked the alert is live for visibility only;
 *   - `sent_recorded_at` is claimed once, by a confirmed delivery: it records `emergency.sent` and
 *     makes the caller run the cancel step — never on an assumed delivery;
 *   - every attempt claims the row under lock (refusing a discarded alert) and counts itself in
 *     `handoff_running` until it ends; Discard takes the same lock and waits for 0 (a marker older
 *     than 2 minutes is a crashed attempt: Discard asks notifications first). If a chunk still
 *     went out after a discard, the alert shows as sent (families got it).
 *
 * A failed attempt with nothing delivered records `emergency.send_failed` (ids and counts only).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface HandOffResult {
  /** This call made the alert live with a confirmed delivery (recorded `emergency.sent`). */
  first: boolean;
  /** Nothing is left to hand off: every recipient was, or the alert was closed. */
  complete: boolean;
}

/**
 * TESTS ONLY: points where a test can make an attempt fail (after the claim, after a chunk went
 * out and before it is confirmed). Production code never replaces them.
 */
export const handoffHooks: { afterClaim: () => Promise<void>; afterEmit: () => Promise<void> } = {
  afterClaim: async () => {},
  afterEmit: async () => {},
};

/** A running-attempt marker older than this is a crashed attempt (Discard checks first). */
export const STALE_ATTEMPT_MS = 2 * 60_000;

const notSent = () =>
  withCode(APIError.unavailable("The alert was not sent. Try again."), "safety_alert_not_sent");

type A = AuthData & { tenantID: string };

/**
 * Hand off at most `maxChunks` chunks, from where the last confirmed one ended. Throws
 * `safety_alert_was_discarded` for a discarded alert, and `safety_alert_not_sent` when an attempt
 * failed before anyone was told; a failure after the alert is live answers `complete: false`
 * (the job throws on that, so Pub/Sub retries). A closed alert is complete: nothing more goes out.
 */
export async function runHandOff(
  a: A,
  broadcastId: string,
  maxChunks: number,
): Promise<HandOffResult> {
  const orm = await getOrm();
  const uuid = fromPublicId("emergencyBroadcast", broadcastId);
  // Claim the attempt under the row lock: a discarded alert is never handed off, a closed or
  // finished one has nothing left, and each running attempt counts itself (Discard waits).
  const claim = await withTenant(orm, a, async (em) => {
    const [row] = await em.execute<{ discarded: boolean; done: boolean; handed_off: number }[]>(
      `SELECT discarded_at IS NOT NULL AS discarded,
              (handoff_completed_at IS NOT NULL OR closed_at IS NOT NULL) AS done, handed_off
         FROM emergency_broadcasts WHERE id = ? AND tenant_id = ${T} FOR UPDATE`,
      [uuid],
    );
    if (!row) throw coded.notFound("safety_alert_not_found", "alert not found");
    if (row.discarded)
      throw coded.failedPrecondition(
        "safety_alert_was_discarded",
        "This alert was discarded. Send a new alert instead.",
      );
    if (!row.done)
      await em.execute(
        `UPDATE emergency_broadcasts
            SET handoff_running = handoff_running + 1, handoff_started_at = now()
          WHERE id = ? AND tenant_id = ${T}`,
        [uuid],
      );
    return row;
  });
  if (claim.done) return { first: false, complete: true };

  // From here every exit takes the attempt off the running count (a crash leaves it to go stale).
  let first = false;
  let from = claim.handed_off;
  let attempted: readonly { dedupeKey: string }[] | null = null;
  let b: { id: string; title: string; kind: string } | null = null;
  let recipientIds: string[] = [];
  try {
    await handoffHooks.afterClaim();
    const loaded = await withTenant(orm, a, async (em) => {
      const row = await em.findOneOrFail(BroadcastRow, { id: broadcastId as never });
      const rs = await em.find(
        RecipientRow,
        { broadcastId: row.id as never },
        { orderBy: { userId: "asc" } },
      );
      return { row, recipientIds: rs.map((r) => r.userId as string) };
    });
    b = loaded.row;
    recipientIds = loaded.recipientIds;
    const intents = emergencyAlertIntents({
      broadcastId: loaded.row.id,
      title: loaded.row.title,
      message: loaded.row.message,
      recipientUserIds: recipientIds,
      at: iso(loaded.row.sentAt)!,
    });
    for (let n = 0; n < maxChunks && from < intents.length; n++) {
      // Closing the alert stops the rest of the hand-off.
      if (n > 0 && (await isClosed(a, uuid))) return { first, complete: true };
      const start = from;
      // A NEW alert's request (nothing handed off yet, a bounded number of chunks) answers after a
      // small first chunk; every later chunk, a resend and the job use the full size.
      const size =
        start === 0 && Number.isFinite(maxChunks) ? INTENTS_FIRST_CHUNK : INTENTS_PER_HANDOFF;
      const chunk = intents.slice(start, start + size);
      attempted = chunk;
      await emitIntentsOrThrow(chunk, a);
      await handoffHooks.afterEmit();
      // Advance only once the chunk is confirmed: a failed confirm is checked on THIS chunk.
      first =
        (await confirm(a, uuid, start + chunk.length, start + chunk.length >= intents.length)) ||
        first;
      from = start + chunk.length;
    }
    if (first) await announceSent(a, b, recipientIds);
    return { first, complete: from >= intents.length };
  } catch (e) {
    warn("safety: emergency alert hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    const live = attempted ? await liveAfterFailure(a, uuid, attempted) : await stateOf(a, uuid);
    first = live.first || first;
    if (!live.notified) {
      await recordAudit(a, a.tenantID, {
        action: "emergency.send_failed",
        scopePath: a.grantedPaths[0] ?? "",
        target: { type: "emergency", id: broadcastId, label: b?.kind ?? "emergency" },
        changes: [{ field: "recipients", after: recipientIds.length, class: "internal" }],
      });
      throw notSent();
    }
    if (first && b) await announceSent(a, b, recipientIds);
    return { first, complete: false };
  } finally {
    await withTenant(orm, a, (em) =>
      em.execute(
        `UPDATE emergency_broadcasts SET handoff_running = GREATEST(handoff_running - 1, 0)
          WHERE id = ? AND tenant_id = ${T}`,
        [uuid],
      ),
    );
  }
}

async function isClosed(a: A, uuid: string): Promise<boolean> {
  const [row] = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ closed: boolean }[]>(
      `SELECT closed_at IS NOT NULL AS closed FROM emergency_broadcasts WHERE id = ? AND tenant_id = ${T}`,
      [uuid],
    ),
  );
  return !!row?.closed;
}

async function stateOf(a: A, uuid: string): Promise<{ notified: boolean; first: boolean }> {
  const [row] = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ notified: boolean }[]>(
      `SELECT notified_at IS NOT NULL AS notified FROM emergency_broadcasts WHERE id = ? AND tenant_id = ${T}`,
      [uuid],
    ),
  );
  return { notified: !!row?.notified, first: false };
}

/**
 * Mark the alert live (inside a transaction holding its row). Families got it, so a discard that
 * slipped in meanwhile is undone: the alert shows as sent. `confirmed` claims the one
 * `sent_recorded_at` (emergency.sent, the cancel step); an assumed delivery doesn't.
 */
async function markLive(
  a: A,
  uuid: string,
  opts: { confirmed: boolean; handedOff?: number; complete?: boolean },
): Promise<boolean> {
  return withTenant(await getOrm(), a, async (em) => {
    const [row] = await em.execute<{ discarded: boolean }[]>(
      `SELECT discarded_at IS NOT NULL AS discarded FROM emergency_broadcasts
        WHERE id = ? AND tenant_id = ${T} FOR UPDATE`,
      [uuid],
    );
    if (row?.discarded) {
      warn("safety: an emergency alert went out after it was discarded; it shows as sent", {
        broadcast: uuid,
      });
      await em.execute(
        `UPDATE emergency_broadcasts SET discarded_at = NULL, closed_at = NULL
          WHERE id = ? AND tenant_id = ${T}`,
        [uuid],
      );
    }
    await em.execute(
      `UPDATE emergency_broadcasts
          SET notified_at = COALESCE(notified_at, now()),
              handed_off = GREATEST(handed_off, ?),
              handoff_completed_at = CASE WHEN ? THEN COALESCE(handoff_completed_at, now())
                                          ELSE handoff_completed_at END
        WHERE id = ? AND tenant_id = ${T}`,
      [opts.handedOff ?? 0, opts.complete === true, uuid],
    );
    if (!opts.confirmed) return false;
    const claimed = await em.execute<{ id: string }[]>(
      `UPDATE emergency_broadcasts SET sent_recorded_at = now()
        WHERE id = ? AND tenant_id = ${T} AND sent_recorded_at IS NULL RETURNING id::text AS id`,
      [uuid],
    );
    return claimed.length > 0;
  });
}

/** A chunk went out: move `handed_off` on and make it live; true when this call recorded it sent. */
const confirm = (a: A, uuid: string, handedOff: number, complete: boolean) =>
  markLive(a, uuid, { confirmed: true, handedOff, complete });

/**
 * After a failed attempt: does notifications hold any alert of the chunk that was being handed
 * off (a chunk can fail part-way, or go out and then fail to be confirmed)? If it does, the alert
 * is live and recorded sent. If we can't tell, it is live for visibility only (never hidden from
 * someone who may have it) but nothing is recorded or cancelled on an assumption.
 */
async function liveAfterFailure(
  a: A,
  uuid: string,
  chunk: readonly { dedupeKey: string }[],
): Promise<{ notified: boolean; first: boolean }> {
  let delivered: number | null;
  try {
    delivered = (
      await notifications.deliveredIntents(
        { dedupeKeys: chunk.map((i) => i.dedupeKey) },
        { authData: a },
      )
    ).delivered;
  } catch (e) {
    delivered = null;
    warn("safety: couldn't check an emergency alert's delivery; showing it as live", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  if (delivered === null) {
    await markLive(a, uuid, { confirmed: false });
    return { notified: true, first: false };
  }
  if (delivered > 0) return { notified: true, first: await markLive(a, uuid, { confirmed: true }) };
  return stateOf(a, uuid);
}

/**
 * Whether anyone holds this alert (every recipient's key, 500 at a time): "yes", "no", or
 * "unknown" when notifications can't be read. Discard asks whenever an attempt ever started and
 * nobody is recorded as told.
 */
export async function anyoneTold(a: A, broadcastId: string): Promise<"yes" | "no" | "unknown"> {
  const recipients = await withTenant(await getOrm(), a, (em) =>
    em.find(RecipientRow, { broadcastId: broadcastId as never }),
  );
  const keys = recipients.map((r) => `emergency_alert:${broadcastId}:${r.userId}`);
  try {
    for (let i = 0; i < keys.length; i += INTENTS_PER_HANDOFF)
      if (
        (
          await notifications.deliveredIntents(
            { dedupeKeys: keys.slice(i, i + INTENTS_PER_HANDOFF) },
            { authData: a },
          )
        ).delivered > 0
      )
        return "yes";
    return "no";
  } catch {
    return "unknown";
  }
}

/** Mark the alert live for visibility (Discard found someone holds it). */
export async function markLiveForVisibility(a: A, broadcastId: string): Promise<void> {
  await markLive(a, fromPublicId("emergencyBroadcast", broadcastId), { confirmed: false });
}

async function announceSent(
  a: AuthData & { tenantID: string },
  b: { id: string; title: string; kind: string },
  recipientIds: readonly string[],
) {
  await recordAudit(a, a.tenantID, {
    action: "emergency.sent",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "emergency", id: b.id, label: b.title },
    changes: [
      { field: "kind", after: b.kind, class: "public" },
      { field: "recipients", after: recipientIds.length, class: "internal" },
    ],
  });
  await publishAlert(a.tenantID, {
    kind: "emergency_sent",
    refId: b.id,
    athleteId: null,
    eventId: null,
    staffId: null,
    severity: b.kind,
    recipientUserIds: [...recipientIds],
  });
}

/** Stage the job that hands off the rest (keyed per broadcast; a repeat is harmless). */
export async function stageHandOff(tenantId: string, broadcastId: string): Promise<boolean> {
  // A few quick tries; if the job still can't be staged, the caller tells staff ("Send to the
  // rest"), and the alert keeps reading "Sending: n of N".
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await emergencyHandoff.publish({
        version: 1,
        dedupeKey: `emergency-handoff:${broadcastId}`,
        tenantId,
        broadcastId,
        occurredAt: new Date().toISOString(),
      });
      return true;
    } catch (e) {
      warn("safety: emergency hand-off job not staged", {
        attempt,
        error: e instanceof Error ? e.message : String(e),
      });
      if (attempt < 3) await new Promise((r) => setTimeout(r, 200 * attempt));
    }
  }
  return false;
}

/** The job: every remaining chunk; a failure is thrown so Pub/Sub retries it. */
export async function onEmergencyHandoff(m: EmergencyHandoffV1): Promise<void> {
  const a = authAs({ tenantID: m.tenantId, name: "Emergency alert" }) as AuthData & {
    tenantID: string;
  };
  let r: HandOffResult;
  try {
    r = await runHandOff(a, m.broadcastId, Number.POSITIVE_INFINITY);
  } catch (e) {
    // A discarded or deleted alert is done; anything else is retried.
    const code = (e as { code?: string }).code;
    if (code === "failed_precondition" || code === "not_found") return;
    throw e;
  }
  // A delivery the job confirmed still gets its cancel step when it is due, with the sender's
  // own authority (left pending for "Cancel the sessions" if that can't be read).
  await runJobCancel(m.tenantId, m.broadcastId);
  // Recipients left (a chunk failed after the alert went live): throw, so Pub/Sub retries.
  if (!r.complete) throw new Error("emergency hand-off incomplete; retrying");
}

export const _emergencyHandoff = new Subscription(emergencyHandoff, "safety-emergency-handoff", {
  handler: onEmergencyHandoff,
  // The job hands off 500 recipients per run and a large academy takes minutes: with the default ack
  // deadline Pub/Sub redelivers the message while the first run is still going (the alert dedupe keeps
  // that from sending twice, but it repeats the work). A failed run still retries at once (the throw
  // above); only a run that dies without answering waits the deadline.
  ackDeadline: "10m",
  retryPolicy: { minBackoff: "5s", maxBackoff: "5m", maxRetries: 50 },
});
