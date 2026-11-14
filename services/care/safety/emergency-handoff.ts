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
import { emitIntentsOrThrow, INTENTS_PER_HANDOFF, iso, publishAlert } from "./core";
import { BroadcastRow, RecipientRow } from "./entities";
import { emergencyHandoff, type EmergencyHandoffV1 } from "./events";
import { getOrm } from "./orm";

/*
 * The emergency alert hand-off (reviews of 731d34208, B2–B4 and L1). A stored broadcast's
 * recipients go to notifications in recipient order, in chunks of 500, each chunk keyed per
 * broadcast and recipient (so a repeat sends nobody anything twice):
 *
 *   - the request (send, Send again) hands off the FIRST chunk itself, so the alert is live at
 *     once and the caller's own authority runs the "cancel sessions" step; the rest goes to the
 *     `emergency-handoff` job, which carries on from `handed_off` and is retried until done;
 *   - `notified_at` is set by the first confirmed chunk, or after a failed attempt when
 *     notifications holds any of this alert (checked by dedupe key): from then on the alert is
 *     live for coaches and families, and can no longer be discarded;
 *   - `handoff_started_at` marks a running attempt (Discard is refused meanwhile); every attempt
 *     takes the row lock to check `discarded_at` first, so a discarded alert is never handed off.
 *
 * `emergency.sent` is recorded once, by the call that made the alert live; a failed attempt with
 * nothing delivered records `emergency.send_failed` (ids and counts only).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface HandOffResult {
  /** This call made the alert live (moved it from "Not sent"). */
  first: boolean;
  /** Every recipient has been handed off. */
  complete: boolean;
}

const notSent = () =>
  withCode(APIError.unavailable("The alert was not sent. Try again."), "safety_alert_not_sent");

/**
 * Hand off at most `maxChunks` chunks, from where the last confirmed one ended. Throws
 * `safety_alert_was_discarded` for a discarded alert, and `safety_alert_not_sent` when an attempt
 * failed before anyone was told; a failure after the alert is live answers `complete: false`.
 */
export async function runHandOff(
  a: AuthData & { tenantID: string },
  broadcastId: string,
  maxChunks: number,
): Promise<HandOffResult> {
  const orm = await getOrm();
  const uuid = fromPublicId("emergencyBroadcast", broadcastId);
  // Claim the attempt under the row lock: a discarded alert is never handed off, and a running
  // attempt keeps Discard away.
  const claim = await withTenant(orm, a, async (em) => {
    const [row] = await em.execute<
      { discarded: boolean; completed: boolean; handed_off: number }[]
    >(
      `SELECT discarded_at IS NOT NULL AS discarded, handoff_completed_at IS NOT NULL AS completed,
              handed_off
         FROM emergency_broadcasts WHERE id = ? AND tenant_id = ${T} FOR UPDATE`,
      [uuid],
    );
    if (!row) throw coded.notFound("safety_alert_not_found", "alert not found");
    if (row.discarded)
      throw coded.failedPrecondition(
        "safety_alert_was_discarded",
        "This alert was discarded. Send a new alert instead.",
      );
    if (!row.completed)
      await em.execute(
        `UPDATE emergency_broadcasts SET handoff_started_at = now() WHERE id = ? AND tenant_id = ${T}`,
        [uuid],
      );
    return row;
  });
  if (claim.completed) return { first: false, complete: true };

  const { b, recipientIds } = await withTenant(orm, a, async (em) => {
    const b = await em.findOneOrFail(BroadcastRow, { id: broadcastId as never });
    const rs = await em.find(
      RecipientRow,
      { broadcastId: b.id as never },
      { orderBy: { userId: "asc" } },
    );
    return { b, recipientIds: rs.map((r) => r.userId as string) };
  });
  const intents = emergencyAlertIntents({
    broadcastId: b.id,
    title: b.title,
    message: b.message,
    recipientUserIds: recipientIds,
    at: iso(b.sentAt)!,
  });

  let first = false;
  let from = claim.handed_off;
  try {
    for (let n = 0; n < maxChunks && from < intents.length; n++) {
      const chunk = intents.slice(from, from + INTENTS_PER_HANDOFF);
      await emitIntentsOrThrow(chunk, a);
      from += chunk.length;
      first = (await confirm(a, uuid, from, from >= intents.length)) || first;
    }
  } catch (e) {
    warn("safety: emergency alert hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    const live = await liveAfterFailure(a, uuid, intents.slice(from, from + INTENTS_PER_HANDOFF));
    first = live.first || first;
    if (!live.notified) {
      await recordAudit(a, a.tenantID, {
        action: "emergency.send_failed",
        scopePath: a.grantedPaths[0] ?? "",
        target: { type: "emergency", id: b.id, label: b.kind },
        changes: [{ field: "recipients", after: recipientIds.length, class: "internal" }],
      });
      throw notSent();
    }
    if (first) await announceSent(a, b, recipientIds);
    return { first, complete: false };
  } finally {
    await withTenant(orm, a, (em) =>
      em.execute(
        `UPDATE emergency_broadcasts SET handoff_started_at = NULL WHERE id = ? AND tenant_id = ${T}`,
        [uuid],
      ),
    );
  }
  if (first) await announceSent(a, b, recipientIds);
  return { first, complete: from >= intents.length };
}

/** A chunk went out: move `handed_off` on, set `notified_at` once; true when this call set it. */
async function confirm(
  a: AuthData & { tenantID: string },
  uuid: string,
  handedOff: number,
  complete: boolean,
): Promise<boolean> {
  return withTenant(await getOrm(), a, async (em) => {
    const firstRows = await em.execute<{ id: string }[]>(
      `UPDATE emergency_broadcasts SET notified_at = now()
        WHERE id = ? AND tenant_id = ${T} AND notified_at IS NULL RETURNING id::text AS id`,
      [uuid],
    );
    await em.execute(
      `UPDATE emergency_broadcasts
          SET handed_off = GREATEST(handed_off, ?),
              handoff_completed_at = CASE WHEN ? THEN COALESCE(handoff_completed_at, now())
                                          ELSE handoff_completed_at END
        WHERE id = ? AND tenant_id = ${T}`,
      [handedOff, complete, uuid],
    );
    return firstRows.length > 0;
  });
}

/**
 * After a failed attempt: does notifications hold any alert of the chunk that failed (a chunk can
 * fail part-way)? If it does, or we can't tell, the alert is live: it must never read "Not sent"
 * or be discarded while someone was told.
 */
async function liveAfterFailure(
  a: AuthData & { tenantID: string },
  uuid: string,
  chunk: readonly { dedupeKey: string }[],
): Promise<{ notified: boolean; first: boolean }> {
  const [row] = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ notified: boolean }[]>(
      `SELECT notified_at IS NOT NULL AS notified FROM emergency_broadcasts WHERE id = ? AND tenant_id = ${T}`,
      [uuid],
    ),
  );
  if (row?.notified) return { notified: true, first: false };
  let anyDelivered = true;
  try {
    anyDelivered =
      (
        await notifications.deliveredIntents(
          { dedupeKeys: chunk.map((i) => i.dedupeKey) },
          { authData: a },
        )
      ).delivered > 0;
  } catch {
    anyDelivered = true; // can't tell: treat as live, never hide an alert someone may have
  }
  if (!anyDelivered) return { notified: false, first: false };
  const first = await withTenant(
    await getOrm(),
    a,
    async (em) =>
      (
        await em.execute<{ id: string }[]>(
          `UPDATE emergency_broadcasts SET notified_at = now()
          WHERE id = ? AND tenant_id = ${T} AND notified_at IS NULL RETURNING id::text AS id`,
          [uuid],
        )
      ).length > 0,
  );
  return { notified: true, first };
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
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

/** The job: every remaining chunk; a failure is thrown so Pub/Sub retries it. */
export async function onEmergencyHandoff(m: EmergencyHandoffV1): Promise<void> {
  const a = authAs({ tenantID: m.tenantId, name: "Emergency alert" }) as AuthData & {
    tenantID: string;
  };
  try {
    await runHandOff(a, m.broadcastId, Number.POSITIVE_INFINITY);
  } catch (e) {
    // A discarded or deleted alert is done; anything else is retried.
    const code = (e as { code?: string }).code;
    if (code === "failed_precondition" || code === "not_found") return;
    throw e;
  }
}

export const _emergencyHandoff = new Subscription(emergencyHandoff, "safety-emergency-handoff", {
  handler: onEmergencyHandoff,
  retryPolicy: { minBackoff: "5s", maxBackoff: "5m", maxRetries: 50 },
});
