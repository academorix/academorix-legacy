import { notificationIntent, type NotificationChannel } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { academyOf, deliverIntent, recipientLocale } from "./core";
import { AnnouncementRow, type AnnouncementE } from "./entities";
import { announcementFanout, type AnnouncementFanoutV1 } from "./events";
import { getOrm } from "./orm";

/*
 * Announcements fan out in the background (ACA-2120).
 *
 *   POST /notifications/admin/announcements    validates, resolves the audience, records the
 *                                              announcement (`sending`, or `scheduled`) with its
 *                                              `recipient_ids`, publishes the batches, answers
 *   notifications-deliveries cron (every 1m)   releases due `scheduled` ones through the same path
 *   announcement-fanout subscription           sends one batch of recipients
 *
 * Idempotent per recipient × channel: a recipient's inbox row is keyed (tenant, recipient,
 * `announcement:<id>:<user>`) under a unique constraint and inserted before any channel is sent;
 * its per-channel delivery rows are written in that same transaction and only when the insert
 * won. A redelivered, retried or concurrent batch therefore finds the row and sends nothing again
 * (recipients already holding it are skipped before any work). The send itself claims each queued
 * delivery row with FOR UPDATE SKIP LOCKED (core.ts `dispatchDue`), so this subscription and the
 * one-minute deliveries cron never send the same row twice.
 *
 * Status: `sending` → `sent` once every recipient has an inbox row. Progress is read from the
 * inbox rows and their delivery rows (`announcementProgress`), never kept as a second counter.
 * Privacy: the message carries ids and offsets only; logs name the announcement and counts.
 */

/** Recipients per Pub/Sub message: about 10–25 s of sends, well inside the ack deadline. */
export const ANNOUNCEMENT_FANOUT_BATCH = 50;

/** Publishes one fan-out message per batch of `recipients`; resolves once all are accepted. */
export async function publishAnnouncementFanOut(
  tenantId: string,
  announcementId: string,
  recipients: number,
): Promise<number> {
  const sends: Promise<string>[] = [];
  for (let from = 0; from < recipients; from += ANNOUNCEMENT_FANOUT_BATCH)
    sends.push(
      announcementFanout.publish({
        version: 1,
        tenantId,
        announcementId,
        from,
        to: Math.min(recipients, from + ANNOUNCEMENT_FANOUT_BATCH),
      }),
    );
  await Promise.all(sends);
  return sends.length;
}

const tenantUuid = (tenantId: string) => fromPublicId("tenant", tenantId);

/** Recipients (raw uuids) of `announcementId` among `userUuids` that already hold its inbox row. */
async function alreadyDelivered(
  em: EntityManager,
  tenantId: string,
  announcementId: string,
  userUuids: string[],
): Promise<Set<string>> {
  if (!userUuids.length) return new Set();
  const rows = await em.execute<{ u: string }[]>(
    `SELECT recipient_user_id::text AS u FROM notifications
      WHERE tenant_id = ?::uuid AND category = 'announcements'
        AND data->>'announcementId' = ? AND recipient_user_id = ANY(?::uuid[])`,
    [tenantUuid(tenantId), announcementId, `{${userUuids.join(",")}}`],
  );
  return new Set(rows.map((r) => r.u));
}

/** Inbox rows written for the announcement so far: one per recipient handled. */
async function handledCount(
  em: EntityManager,
  tenantId: string,
  announcementId: string,
): Promise<number> {
  const [r] = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM notifications
      WHERE tenant_id = ?::uuid AND category = 'announcements' AND data->>'announcementId' = ?`,
    [tenantUuid(tenantId), announcementId],
  );
  return Number(r?.n ?? 0);
}

/** `sending` → `sent` once every recipient was handled (idempotent; a no-op otherwise). */
async function completeIfDone(em: EntityManager, tenantId: string, ann: AnnouncementE) {
  if ((await handledCount(em, tenantId, ann.id)) < ann.recipients) return false;
  await em.execute(
    `UPDATE announcements SET status = 'sent'
      WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'sending'`,
    [tenantUuid(tenantId), fromPublicId("announcement", ann.id)],
  );
  return true;
}

export interface FanOutBatchResult {
  /** Recipients sent to by this call. */
  sent: number;
  /** Recipients that already had the announcement (a redelivery or a concurrent batch). */
  already: number;
  /** Recipients whose send threw; the message is retried for them. */
  failed: number;
}

/**
 * Sends recipients `[from, to)` of one announcement. Safe to call any number of times with the
 * same message. Throws after the batch when a recipient failed, so Pub/Sub retries it (only the
 * recipients still missing are sent on the retry).
 */
export async function fanOutBatch(msg: AnnouncementFanoutV1): Promise<FanOutBatchResult> {
  const now = new Date();
  const orm = await getOrm();
  const loaded = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const ann = await em.findOne(AnnouncementRow, { id: msg.announcementId as never });
    // Gone (erased academy / member) or not yet due: nothing to send.
    if (!ann || ann.sendAt.getTime() > now.getTime() + 60_000) return null;
    const slice = ann.recipientIds.slice(msg.from, msg.to).map(String);
    const done = await alreadyDelivered(em, msg.tenantId, ann.id, slice);
    return { ann, todo: slice.filter((u) => !done.has(u)), already: done.size };
  });
  if (!loaded) return { sent: 0, already: 0, failed: 0 };
  const { ann, todo } = loaded;

  const translations = ann.translations ?? {};
  const academy = Object.keys(translations).length ? await academyOf(msg.tenantId) : null;
  let sent = 0;
  let failed = 0;
  let lastError = "";
  for (const raw of todo) {
    const userId = toPublicId("user", raw);
    try {
      // Each recipient gets their language's translation when there is one.
      const translation = academy
        ? translations[await recipientLocale(msg.tenantId, userId, academy)]
        : undefined;
      await deliverIntent(
        msg.tenantId,
        notificationIntent("announcements", "announcement", {
          dedupeKey: `announcement:${ann.id}:${userId}`,
          recipientUserId: userId,
          title: translation?.title ?? ann.title,
          body: translation?.body ?? ann.body,
          createdAt: ann.createdAt.toISOString(),
          channels: [...ann.channels] as NotificationChannel[],
          data: { announcementId: ann.id },
        }),
      );
      sent++;
    } catch (e) {
      failed++;
      lastError = e instanceof Error ? e.message.slice(0, 120) : "error";
    }
  }
  await withTenant(orm, { tenantID: msg.tenantId }, (em) => completeIfDone(em, msg.tenantId, ann));
  if (failed) {
    // Ids and counts only: never a recipient, title or body.
    warn("announcement fan-out batch had failures; retrying", {
      announcementId: ann.id,
      from: msg.from,
      to: msg.to,
      failed,
      error: lastError,
    });
    throw new Error(`announcement ${ann.id}: ${failed} of ${todo.length} recipients failed`);
  }
  return { sent, already: loaded.already, failed };
}

export const _announcementFanout = new Subscription(
  announcementFanout,
  "notifications-announcement-fanout",
  {
    handler: async (msg) => {
      await fanOutBatch(msg);
    },
    // Two batches at a time per instance: the sends share the notifications database with
    // everything else. A batch of 50 is 10–25 s; the deadline leaves room for a slow provider.
    maxConcurrency: 2,
    ackDeadline: "5m",
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);

/**
 * Releases this academy's due `scheduled` announcements (the deliveries cron): publishes their
 * batches first, then marks them `sending` (or `sent` with no recipients). A crash between the
 * two publishes them again on the next run, which the per-recipient keys make harmless.
 */
export async function releaseDueAnnouncements(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const due = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(AnnouncementRow, { status: "scheduled", sendAt: { $lte: now } }),
  );
  let released = 0;
  for (const ann of due) {
    try {
      await publishAnnouncementFanOut(tenantId, ann.id, ann.recipients);
    } catch (e) {
      warn("scheduled announcement not released; next run retries", {
        announcementId: ann.id,
        error: e instanceof Error ? e.message.slice(0, 120) : "error",
      });
      continue;
    }
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE announcements SET status = ?
          WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'scheduled'`,
        [
          ann.recipients > 0 ? "sending" : "sent",
          tenantUuid(tenantId),
          fromPublicId("announcement", ann.id),
        ],
      ),
    );
    released++;
  }
  return released;
}

export interface AnnouncementProgress {
  /** Recipients resolved when it was sent / scheduled. */
  recipients: number;
  /** Recipients handled so far (their inbox row exists). */
  handled: number;
  /** Channel sends out to a provider or in the inbox (sent / delivered / opened …). */
  delivered: number;
  /** Channel sends still queued (deferred by quiet hours, digest, retry). */
  pending: number;
  /** Channel sends that failed or bounced: each one is in the delivery log. */
  failed: number;
  /** Channels a recipient's preferences or the academy's set-up left out. */
  skipped: number;
}

/**
 * Progress per announcement, read from the inbox rows (one per recipient handled) and their
 * delivery rows (one per channel sent). Inside withTenant.
 */
export async function announcementProgress(
  em: EntityManager,
  tenantId: string,
  anns: readonly { id: string; recipients: number; channels: readonly string[] }[],
): Promise<Map<string, AnnouncementProgress>> {
  const out = new Map<string, AnnouncementProgress>();
  if (!anns.length) return out;
  const rows = await em.execute<
    {
      ann: string;
      handled: number;
      deliveries: number;
      delivered: number;
      pending: number;
      failed: number;
      skipped: number;
    }[]
  >(
    `SELECT n.data->>'announcementId' AS ann,
            count(DISTINCT n.id)::int AS handled,
            count(d.id)::int AS deliveries,
            count(d.id) FILTER (WHERE d.status NOT IN ('queued', 'failed', 'bounced', 'skipped'))::int AS delivered,
            count(d.id) FILTER (WHERE d.status = 'queued')::int AS pending,
            count(d.id) FILTER (WHERE d.status IN ('failed', 'bounced'))::int AS failed,
            count(d.id) FILTER (WHERE d.status = 'skipped')::int AS skipped
       FROM notifications n
       LEFT JOIN deliveries d ON d.tenant_id = n.tenant_id AND d.notification_id = n.id
      WHERE n.tenant_id = ?::uuid AND n.category = 'announcements'
        AND n.data->>'announcementId' = ANY(?::text[])
      GROUP BY 1`,
    [tenantUuid(tenantId), `{${anns.map((a) => a.id).join(",")}}`],
  );
  const byId = new Map(rows.map((r) => [r.ann, r]));
  for (const a of anns) {
    const r = byId.get(a.id);
    const handled = Number(r?.handled ?? 0);
    const deliveries = Number(r?.deliveries ?? 0);
    out.set(a.id, {
      recipients: a.recipients,
      handled,
      delivered: Number(r?.delivered ?? 0),
      pending: Number(r?.pending ?? 0),
      failed: Number(r?.failed ?? 0),
      // Planned-but-skipped rows, plus channels never planned for a handled recipient.
      skipped:
        Number(r?.skipped ?? 0) + Math.max(0, handled * new Set(a.channels).size - deliveries),
    });
  }
  return out;
}
