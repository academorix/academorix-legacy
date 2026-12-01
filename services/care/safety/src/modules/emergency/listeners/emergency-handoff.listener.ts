import { fromPublicId, withTenant } from "@academorix/db";
import { emergencyAlertIntents } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded, withCode } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { recordAudit } from "../../safety/functions/audit-publish.function";
import {
  emitIntentsOrThrow,
  INTENTS_PER_HANDOFF,
  iso,
  publishAlert,
} from "../../read_model/services/core.service";
import { BroadcastRow, RecipientRow } from "../../../database/entities/entities";
import { runJobCancel } from "../services/emergency-cancel.service";
import { emergencyHandoff, type EmergencyHandoffV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import {
  FIRST_CHUNK_DEFAULT,
  FIRST_CHUNK_KEY,
  firstChunkFrom,
} from "../../safety_admin/functions/settings-definitions.function";

/*
 * The emergency alert hand-off (reviews of 731d34208 and de33507fa, ACA-2190). A stored
 * broadcast's recipients go to notifications in recipient order, in chunks of HANDOFF_CHUNK, each
 * keyed per broadcast and recipient (so a repeat sends nobody anything twice). The request never
 * does it: send and Send again store `handoff_requested_at`, stage the `emergency-handoff` job and
 * answer at once ("Sending to N"); the job (and the sweeper, `emergency-sweeper.ts`, when a job was
 * lost or gave out) does the work:
 *
 *   - one attempt at a time holds the alert (`handoff_lease`, its `handoff_started_at` a heartbeat
 *     every confirmed chunk moves on); a second attempt while the first is alive answers `busy` and
 *     sends nothing, one whose heartbeat is older than STALE_ATTEMPT_MS is a crashed attempt and the
 *     next one takes over. It carries on with the recipients that have no `notified_at`, so a crash
 *     or restart resends only the chunk that was not confirmed (the dedupe keys keep that harmless);
 *   - `emergency_recipients.notified_at` is set per recipient when its chunk is confirmed: a
 *     recipient sees the alert from then on. `emergency_broadcasts.notified_at` (live for console
 *     staff, no longer discardable) is set by the first confirmed chunk, or after a failed attempt
 *     when notifications holds any alert of the chunk that was being handed off; if that can't be
 *     checked the alert is live for visibility only;
 *   - `sent_recorded_at` is claimed once, by a confirmed delivery: it records `emergency.sent` and
 *     makes the job run the cancel step - never on an assumed delivery;
 *   - every attempt claims the row under lock (refusing a discarded alert); Discard takes the same
 *     lock and refuses while an attempt's heartbeat is fresh (a stale one: Discard asks
 *     notifications first). If a chunk still went out after a discard, the alert shows as sent.
 *
 * A failed attempt with nothing delivered records `emergency.send_failed` (ids and counts only).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** Recipients per chunk: about five seconds of delivery, and one heartbeat and one visibility step each. */
export const HANDOFF_CHUNK = 25;

/*
 * The first chunk of a FRESH alert (nobody reached yet) is the platform setting
 * `safety.emergency.firstChunkSize` (lead ruling EM-4, ACA-911; ./settings-definitions.ts), default
 * 50: its confirmation makes the alert live and runs the cancel step, so it reaches that many at
 * once. A resumed hand-off (someone already reached) and every later chunk use HANDOFF_CHUNK.
 */

/**
 * The first chunk's size for the academy's fresh alert, read once per attempt: the platform's
 * value (no academy or member override), FIRST_CHUNK_DEFAULT whenever settings can't answer or
 * answers nonsense, so a configuration outage never changes how an alert is sent.
 */
export async function firstChunkSize(tenantId: string): Promise<number> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "safety." });
    return firstChunkFrom(entries.find((e) => e.key === FIRST_CHUNK_KEY)?.value);
  } catch (e) {
    warn("safety: the emergency first chunk setting could not be read, the default applies", {
      error: e instanceof Error ? e.message : String(e),
    });
    return FIRST_CHUNK_DEFAULT;
  }
}

/** Chunks a fresh alert to `recipients` people takes (one emit each). */
export function chunksFor(recipients: number, first: number = FIRST_CHUNK_DEFAULT): number {
  if (recipients <= 0) return 0;
  return recipients <= first ? 1 : 1 + Math.ceil((recipients - first) / HANDOFF_CHUNK);
}

/** Recipients a fresh alert has handed off after `chunks` confirmed chunks (before the last one). */
export function handedOffAfter(chunks: number, first: number = FIRST_CHUNK_DEFAULT): number {
  return chunks <= 0 ? 0 : first + (chunks - 1) * HANDOFF_CHUNK;
}

export interface HandOffResult {
  /** This call made the alert live with a confirmed delivery (recorded `emergency.sent`). */
  first: boolean;
  /** Nothing is left to hand off: every recipient was, or the alert was closed. */
  complete: boolean;
  /** Another attempt holds the alert (or took it over): this call sent nothing more. */
  busy?: boolean;
}

/**
 * TESTS ONLY: points where a test can make an attempt fail (after the claim, after a chunk went
 * out and before it is confirmed). Production code never replaces them.
 */
export const handoffHooks: { afterClaim: () => Promise<void>; afterEmit: () => Promise<void> } = {
  afterClaim: async () => {},
  afterEmit: async () => {},
};

/** An attempt whose heartbeat is older than this is a crashed attempt (Discard checks first). */
export const STALE_ATTEMPT_MS = 2 * 60_000;

const notSent = () =>
  withCode(APIError.unavailable("The alert was not sent. Try again."), "safety_alert_not_sent");

type A = AuthData & { tenantID: string };

/**
 * Hand off at most `maxChunks` chunks to the recipients nobody confirmed yet. Throws
 * `safety_alert_was_discarded` for a discarded alert, and `safety_alert_not_sent` when an attempt
 * failed before anyone was told; a failure after the alert is live answers `complete: false`
 * (the job throws on that, so Pub/Sub retries). A closed alert, or one the sweeper gave up on, is
 * complete: nothing more goes out. `afterFirst` runs once the first confirmed delivery was
 * recorded (the job's cancel step), never failing the hand-off.
 */
export async function runHandOff(
  a: A,
  broadcastId: string,
  maxChunks: number,
  opts: { afterFirst?: () => Promise<unknown> } = {},
): Promise<HandOffResult> {
  const orm = await getOrm();
  const uuid = fromPublicId("emergencyBroadcast", broadcastId);
  // Claim the attempt under the row lock: a discarded alert is never handed off, a closed or
  // finished one has nothing left, and one attempt at a time holds the alert (the lease).
  const claim = await withTenant(orm, a, async (em) => {
    const [row] = await em.execute<{ discarded: boolean; done: boolean; busy: boolean }[]>(
      `SELECT discarded_at IS NOT NULL AS discarded,
              (handoff_completed_at IS NOT NULL OR closed_at IS NOT NULL
                 OR handoff_gave_up_at IS NOT NULL) AS done,
              (handoff_running > 0 AND handoff_started_at > now() - make_interval(secs => ?)) AS busy
         FROM emergency_broadcasts WHERE id = ? AND tenant_id = ${T} FOR UPDATE`,
      [STALE_ATTEMPT_MS / 1000, uuid],
    );
    if (!row) throw coded.notFound("safety_alert_not_found", "alert not found");
    if (row.discarded)
      throw coded.failedPrecondition(
        "safety_alert_was_discarded",
        "This alert was discarded. Send a new alert instead.",
      );
    if (row.done || row.busy) return { ...row, lease: null as string | null };
    const [held] = await em.execute<{ lease: string }[]>(
      `UPDATE emergency_broadcasts
          SET handoff_running = 1, handoff_started_at = now(), handoff_lease = gen_random_uuid()
        WHERE id = ? AND tenant_id = ${T} RETURNING handoff_lease::text AS lease`,
      [uuid],
    );
    return { ...row, lease: held!.lease };
  });
  if (claim.done) return { first: false, complete: true };
  if (!claim.lease) return { first: false, complete: false, busy: true };
  const lease = claim.lease;

  // From here every exit takes the lease off (a crash leaves it to go stale).
  let first = false;
  let announced = false;
  let attempted: readonly { dedupeKey: string }[] | null = null;
  let b: { id: string; title: string; kind: string } | null = null;
  let recipientIds: string[] = [];
  const announce = async () => {
    if (announced || !b) return;
    announced = true;
    await announceSent(a, b, recipientIds);
    try {
      await opts.afterFirst?.();
    } catch (e) {
      warn("safety: the cancel step after an emergency alert failed", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  };
  try {
    await handoffHooks.afterClaim();
    const loaded = await withTenant(orm, a, async (em) => {
      const row = await em.findOneOrFail(BroadcastRow, { id: broadcastId as never });
      const rs = await em.find(
        RecipientRow,
        { broadcastId: row.id as never },
        { orderBy: { userId: "asc" } },
      );
      return { row, rs };
    });
    b = loaded.row;
    recipientIds = loaded.rs.map((r) => r.userId as string);
    const pending = loaded.rs.filter((r) => !r.notifiedAt).map((r) => r.userId as string);
    const intents = emergencyAlertIntents({
      broadcastId: loaded.row.id,
      title: loaded.row.title,
      message: loaded.row.message,
      recipientUserIds: pending,
      at: iso(loaded.row.sentAt)!,
    });
    // A fresh alert opens with the platform's first chunk (EM-4); a resumed one goes on in
    // HANDOFF_CHUNK steps.
    const fresh = pending.length > 0 && pending.length === loaded.rs.length;
    const opening = fresh ? await firstChunkSize(a.tenantID) : HANDOFF_CHUNK;
    let from = 0;
    for (let n = 0; n < maxChunks && from < intents.length; n++) {
      // Closing the alert stops the rest of the hand-off; so does losing the lease (an attempt
      // that was taken over after a stall must not keep sending next to the new one).
      if (n > 0) {
        const state = await leaseState(a, uuid, lease);
        if (state.closed) return { first, complete: true };
        if (!state.mine) return { first, complete: false, busy: true };
      }
      const start = from;
      const chunk = intents.slice(start, start + (n === 0 ? opening : HANDOFF_CHUNK));
      attempted = chunk;
      // Only the pushes go out in the call; the emails and texts follow on notifications' lanes,
      // so the next chunk never waits on the email provider's rate (ACA-2249).
      await emitIntentsOrThrow(chunk, a, { pushesOnlyInline: true });
      await handoffHooks.afterEmit();
      // Advance only once the chunk is confirmed: a failed confirm is checked on THIS chunk.
      const recorded = await confirm(a, uuid, lease, pending.slice(start, start + chunk.length));
      first = recorded || first;
      from = start + chunk.length;
      if (recorded) await announce();
    }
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
    if (live.first) await announce();
    return { first, complete: false };
  } finally {
    await withTenant(orm, a, (em) =>
      em.execute(
        `UPDATE emergency_broadcasts SET handoff_running = 0
          WHERE id = ? AND tenant_id = ${T} AND handoff_lease = ?::uuid`,
        [uuid, lease],
      ),
    );
  }
}

async function leaseState(
  a: A,
  uuid: string,
  lease: string,
): Promise<{ closed: boolean; mine: boolean }> {
  const [row] = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ closed: boolean; mine: boolean }[]>(
      `SELECT closed_at IS NOT NULL AS closed, handoff_lease = ?::uuid AS mine
         FROM emergency_broadcasts WHERE id = ? AND tenant_id = ${T}`,
      [lease, uuid],
    ),
  );
  return { closed: !!row?.closed, mine: !!row?.mine };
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
 * `sent_recorded_at` (emergency.sent, the cancel step); an assumed delivery doesn't. `userIds` are
 * the recipients of a confirmed chunk: each gets its own `notified_at` (it sees the alert from
 * then on), `handed_off` is recounted from them, the lease's heartbeat moves on and the sweeper's
 * no-progress count restarts.
 */
async function markLive(
  a: A,
  uuid: string,
  opts: { confirmed: boolean; userIds?: readonly string[]; lease?: string },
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
    const ids = opts.userIds ?? [];
    if (ids.length)
      await em.execute(
        `UPDATE emergency_recipients SET notified_at = COALESCE(notified_at, now())
          WHERE broadcast_id = ? AND tenant_id = ${T} AND user_id = ANY(?::uuid[])`,
        [uuid, `{${ids.map((u) => fromPublicId("user", u)).join(",")}}`],
      );
    await em.execute(
      `UPDATE emergency_broadcasts
          SET notified_at = COALESCE(notified_at, now()),
              handed_off = (SELECT count(*) FROM emergency_recipients r
                             WHERE r.broadcast_id = emergency_broadcasts.id AND r.notified_at IS NOT NULL),
              handoff_completed_at = CASE
                WHEN NOT EXISTS (SELECT 1 FROM emergency_recipients r
                                  WHERE r.broadcast_id = emergency_broadcasts.id AND r.notified_at IS NULL)
                  THEN COALESCE(handoff_completed_at, now()) ELSE handoff_completed_at END,
              handoff_started_at = CASE WHEN ?::uuid IS NOT NULL AND handoff_lease = ?::uuid
                                        THEN now() ELSE handoff_started_at END,
              handoff_sweeps = CASE WHEN ? THEN 0 ELSE handoff_sweeps END
        WHERE id = ? AND tenant_id = ${T}`,
      [opts.lease ?? null, opts.lease ?? null, ids.length > 0, uuid],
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

/** A chunk went out: make its recipients live and the alert too; true when this call recorded it sent. */
const confirm = (a: A, uuid: string, lease: string, userIds: readonly string[]) =>
  markLive(a, uuid, { confirmed: true, userIds, lease });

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

/**
 * Ask for the hand-off (send, Send again): stored under the alert's row lock, so the sweeper finds
 * it even if this process dies before the job is staged, and stage the job. Send again also clears
 * a give-up, so a hand-off the sweeper stopped on starts afresh. Throws `safety_alert_was_discarded`
 * for a discarded alert. Answers `queued: false` when the job couldn't be staged after a few tries
 * (the sweeper still carries on) and `nothing: true` when every recipient was handed off already.
 */
export async function requestHandOff(
  a: A,
  broadcastId: string,
): Promise<{ queued: boolean; nothing: boolean }> {
  const uuid = fromPublicId("emergencyBroadcast", broadcastId);
  const state = await withTenant(await getOrm(), a, async (em) => {
    const [row] = await em.execute<{ discarded: boolean; done: boolean }[]>(
      `SELECT discarded_at IS NOT NULL AS discarded,
              (handoff_completed_at IS NOT NULL OR closed_at IS NOT NULL) AS done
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
            SET handoff_requested_at = now(), handoff_sweeps = 0, handoff_gave_up_at = NULL
          WHERE id = ? AND tenant_id = ${T}`,
        [uuid],
      );
    return row;
  });
  if (state.done) return { queued: true, nothing: true };
  return { queued: await stageHandOff(a.tenantID, broadcastId), nothing: false };
}

/**
 * The job: every remaining chunk; a failure is thrown so Pub/Sub retries it. An attempt that finds
 * another one alive on the alert ends quietly (the live one carries on; if it dies the sweeper
 * stages the job again).
 */
export async function onEmergencyHandoff(m: EmergencyHandoffV1): Promise<void> {
  const a = authAs({ tenantID: m.tenantId, name: "Emergency alert" }) as AuthData & {
    tenantID: string;
  };
  const cancel = () => runJobCancel(m.tenantId, m.broadcastId);
  let r: HandOffResult;
  try {
    // The cancel step runs with the sender's own authority as soon as the first delivery is
    // confirmed (left pending for "Cancel the sessions" if that can't be read).
    r = await runHandOff(a, m.broadcastId, Number.POSITIVE_INFINITY, { afterFirst: cancel });
  } catch (e) {
    // A discarded or deleted alert is done; anything else is retried.
    const code = (e as { code?: string }).code;
    if (code === "failed_precondition" || code === "not_found") return;
    throw e;
  }
  if (r.busy) return;
  // A delivery an earlier attempt confirmed still gets its cancel step when it is due.
  await cancel();
  // Recipients left (a chunk failed after the alert went live): throw, so Pub/Sub retries.
  if (!r.complete) throw new Error("emergency hand-off incomplete; retrying");
}

export const _emergencyHandoff = new Subscription(emergencyHandoff, "safety-emergency-handoff", {
  handler: onEmergencyHandoff,
  // A large academy takes minutes: with the default ack deadline Pub/Sub redelivers the message while
  // the first run is still going (the lease makes the second run end at once). A failed run still
  // retries at once (the throw above); a run that dies without answering waits the deadline, and the
  // sweeper (emergency-sweeper.ts) stages the job again after a few minutes of silence.
  ackDeadline: "10m",
  retryPolicy: { minBackoff: "5s", maxBackoff: "5m", maxRetries: 50 },
});
