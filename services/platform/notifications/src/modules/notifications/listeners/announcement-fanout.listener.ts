import { notificationIntent, type NotificationChannel } from "@academorix/domain";
import { InvalidIdError, fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { fanoutAttempts } from "../../../infra/cache";
import { withBatchScope } from "../functions/batch-reads.function";
import {
  academyOf,
  deliverIntent,
  dispatchDue,
  errLabel,
  reapInterruptedDeliveries,
  reportUndeliveredEmergencies,
  recipientLocale,
} from "../services/core.service";
import { deliverIntents, prefetchPeople } from "../services/fanout.service";
import {
  AnnouncementRow,
  DeliveryRow,
  type AnnouncementE,
} from "../../../database/entities/entities";
import { announcementFanout, type AnnouncementFanoutV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Announcements fan out in the background (ACA-2120).
 *
 *   POST /notifications/admin/announcements    validates, resolves the audience, records the
 *                                              announcement (`scheduled`, with its `recipient_ids`
 *                                              and the request's idempotency key under a unique
 *                                              index), then claims and publishes it (`startFanOut`)
 *                                              only if THIS request created the row; answers
 *   notifications-deliveries cron (every 1m)   releases due `scheduled` ones the same way, and
 *                                              sweeps stalled `sending` ones (`sweepStuck…`)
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
 * Status: `scheduled` → `sending` (set FIRST, before anything is published, so a fast batch can
 * never finish before the status change) → `sent` once every recipient has an inbox row. A
 * recipient that could not be sent to (final attempt, permanent error, or a stalled send found by
 * the sweeper) gets a placeholder inbox row (`in_inbox = false`, kind `announcement_lost`) and a
 * FAILED delivery row, so nobody vanishes: the announcement then ends `sent_with_failures` and the
 * failure is in the delivery log. That placeholder carries no announcement content, so it is never
 * retried from the log (`retryDelivery` refuses it, `canRetry` is false): the sender sends the
 * announcement to that recipient again. Progress is read from the inbox rows and their delivery rows
 * (`announcementProgress`), never kept as a second counter.
 * Privacy: the message carries ids and offsets only; logs name the announcement, counts and an
 * error code or name, never an ORM message, recipient, title or body.
 */

/** Recipients per Pub/Sub message: about 10–25 s of sends, well inside the ack deadline. */
export const ANNOUNCEMENT_FANOUT_BATCH = 50;

type Publish = (msg: AnnouncementFanoutV1) => Promise<unknown>;
let publishOverride: Publish | null = null;
/** Test hook: replace the bus publish (to observe the status at publish time, or to refuse). */
export function overrideFanoutPublisher(fn: Publish | null): void {
  publishOverride = fn;
}

/** Publishes one fan-out message per batch of `recipients`; resolves once all are accepted. */
export async function publishAnnouncementFanOut(
  tenantId: string,
  announcementId: string,
  recipients: number,
): Promise<number> {
  const sends: Promise<unknown>[] = [];
  for (let from = 0; from < recipients; from += ANNOUNCEMENT_FANOUT_BATCH)
    sends.push(
      (publishOverride ?? ((m) => announcementFanout.publish(m)))({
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

export interface NewAnnouncement {
  audience: { scopeIds: string[]; teamIds: string[]; personas: string[] };
  channels: string[];
  title: string;
  body: string;
  translations: Record<string, { title: string; body: string }>;
  pinned: boolean;
  sendAt: Date;
  /** Resolved audience (public user ids). */
  userIds: string[];
  audienceLabel: string;
  createdBy: string;
  idempotencyKey: string;
  now: Date;
}

/**
 * Records an announcement once per (tenant, creator, Idempotency-Key): INSERT … ON CONFLICT DO
 * NOTHING under the partial unique index from migration 21, inside the caller's own transaction.
 * Two concurrent requests with one key therefore create one row; the second waits for the first
 * to commit, finds its row and reports `created: false`, and must not publish. A send that is
 * due now is recorded `scheduled` and claimed by `startFanOut` straight after (a crash in between
 * leaves it for the deliveries cron); nobody to send to is `sent` at once.
 */
export async function recordAnnouncement(
  em: EntityManager,
  tenantId: string,
  n: NewAnnouncement,
): Promise<{ id: string; created: boolean; status: string; recipients: number; sendAt: Date }> {
  const later = n.sendAt.getTime() > n.now.getTime() + 60_000;
  const status = later || n.userIds.length > 0 ? "scheduled" : "sent";
  const id = newPublicId("announcement");
  const createdBy = fromPublicId("user", n.createdBy);
  const inserted = await em.execute<{ id: string }[]>(
    `INSERT INTO announcements (id, tenant_id, audience, channels, title, body, translations, pinned,
                                send_at, status, recipients, recipient_ids, audience_label,
                                created_by, created_at, idempotency_key)
     VALUES (?::uuid, ?::uuid, ?::jsonb, ?::text[], ?, ?, ?::jsonb, ?, ?::timestamptz, ?, ?,
             ?::uuid[], ?, ?::uuid, ?::timestamptz, ?)
     ON CONFLICT (tenant_id, created_by, idempotency_key) WHERE idempotency_key IS NOT NULL
     DO NOTHING RETURNING id::text AS id`,
    [
      fromPublicId("announcement", id),
      tenantUuid(tenantId),
      JSON.stringify(n.audience),
      `{${n.channels.join(",")}}`,
      n.title,
      n.body,
      JSON.stringify(n.translations),
      n.pinned,
      n.sendAt.toISOString(),
      status,
      n.userIds.length,
      `{${n.userIds.map((u) => fromPublicId("user", u)).join(",")}}`,
      n.audienceLabel,
      createdBy,
      n.now.toISOString(),
      n.idempotencyKey,
    ],
  );
  if (inserted.length)
    return { id, created: true, status, recipients: n.userIds.length, sendAt: n.sendAt };
  const [existing] = await em.execute<
    { id: string; status: string; recipients: number; send_at: Date }[]
  >(
    `SELECT id::text AS id, status, recipients, send_at FROM announcements
      WHERE tenant_id = ?::uuid AND created_by = ?::uuid AND idempotency_key = ?`,
    [tenantUuid(tenantId), createdBy, n.idempotencyKey],
  );
  return {
    id: toPublicId("announcement", existing!.id),
    created: false,
    status: existing!.status,
    recipients: Number(existing!.recipients),
    sendAt: new Date(existing!.send_at),
  };
}

/** An error's code or name: what logs and delivery rows carry, never the (ORM) message text. */
const errCode = (e: unknown) =>
  e instanceof APIError ? e.code : e instanceof Error ? e.name || "Error" : "error";

/** Retrying cannot help: a malformed id, or a refusal the same call will repeat. */
const isPermanent = (e: unknown) =>
  e instanceof InvalidIdError ||
  (e instanceof APIError &&
    ["invalid_argument", "not_found", "permission_denied", "failed_precondition"].includes(e.code));

/**
 * `sending` → `sent` once every recipient was handled; `sent_with_failures` when any of them is
 * a lost one (idempotent; a no-op otherwise).
 */
async function completeIfDone(em: EntityManager, tenantId: string, ann: AnnouncementE) {
  if ((await handledCount(em, tenantId, ann.id)) < ann.recipients) return false;
  await em.execute(
    `UPDATE announcements
        SET status = CASE WHEN EXISTS (
              SELECT 1 FROM notifications n
               WHERE n.tenant_id = ?::uuid AND n.category = 'announcements'
                 AND n.kind = 'announcement_lost' AND n.data->>'announcementId' = ?)
            THEN 'sent_with_failures' ELSE 'sent' END
      WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'sending'`,
    [tenantUuid(tenantId), ann.id, tenantUuid(tenantId), fromPublicId("announcement", ann.id)],
  );
  return true;
}

/**
 * Records recipients (raw uuids) that could not be sent to: a placeholder inbox row (hidden from
 * the recipient, same dedupe key, so a late retry skips them) and one FAILED delivery row on the
 * announcement's first channel, with `code` as its last error. Inside withTenant.
 */
async function recordLost(
  em: EntityManager,
  tenantId: string,
  ann: Pick<AnnouncementE, "id" | "title" | "channels">,
  users: string[],
  code: string,
  now: Date,
): Promise<number> {
  let n = 0;
  for (const raw of users) {
    const userId = toPublicId("user", raw);
    const id = newPublicId("notification");
    const inserted = await em.execute<{ id: string }[]>(
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data,
                                  actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?, ?::uuid, ?, 'announcements', 'announcement_lost', ?, '', ?::jsonb, '[]'::jsonb, false, false, ?, ?)
       ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) DO NOTHING RETURNING id::text AS id`,
      [
        fromPublicId("notification", id),
        tenantUuid(tenantId),
        raw,
        ann.title,
        JSON.stringify({ announcementId: ann.id }),
        `announcement:${ann.id}:${userId}`,
        now.toISOString(),
      ],
    );
    if (!inserted.length) continue;
    em.create(DeliveryRow, {
      id: newPublicId("delivery"),
      tenantId: tenantId as never,
      notificationId: id as never,
      recipientUserId: userId as never,
      channel: ann.channels[0] ?? "in_app",
      mode: "instant",
      status: "failed",
      attempts: [{ at: now.toISOString(), status: "failed", error: code }],
      providerRef: null,
      sendAt: now,
      nextRetryAt: null,
      lastError: code,
      createdAt: now,
      updatedAt: now,
    });
    n++;
  }
  await em.flush();
  return n;
}

export interface FanOutBatchResult {
  /** Recipients sent to by this call. */
  sent: number;
  /** Recipients that already had the announcement (a redelivery or a concurrent batch). */
  already: number;
  /** Recipients whose send threw; the message is retried for them. */
  failed: number;
  /** Recipients given up on (final attempt or permanent error): a failed delivery row each. */
  lost: number;
}

export interface FanOutOptions {
  /** This is the batch's last attempt: whoever still fails is recorded lost, not retried. */
  final?: boolean;
  /** Test hook: the per-recipient send. */
  deliver?: typeof deliverIntent;
}

/**
 * Sends recipients `[from, to)` of one announcement. Safe to call any number of times with the
 * same message. A recipient whose send throws is retried (the batch throws, Pub/Sub redelivers,
 * only the recipients still missing are sent); on the final attempt, or for a permanent error,
 * they are recorded lost instead, so nobody silently vanishes.
 */
export async function fanOutBatch(
  msg: AnnouncementFanoutV1,
  opts: FanOutOptions = {},
): Promise<FanOutBatchResult> {
  const deliver = opts.deliver ?? deliverIntent;
  const now = new Date();
  const orm = await getOrm();
  const loaded = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const ann = await em.findOne(AnnouncementRow, { id: msg.announcementId as never });
    // Gone (erased academy / member) or not yet due: nothing to send.
    if (!ann || ann.sendAt.getTime() > now.getTime() + 60_000) return null;
    // Heartbeat: a batch that starts is activity. A backlog queued behind maxConcurrency (large
    // audiences) keeps moving the sweeper's cutoff, so only one that stops starting batches is
    // given up. `sending_since` therefore reads "the latest batch start", not only the release.
    await em.execute(
      `UPDATE announcements SET sending_since = now()
        WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'sending'`,
      [tenantUuid(msg.tenantId), fromPublicId("announcement", ann.id)],
    );
    const slice = ann.recipientIds.slice(msg.from, msg.to).map(String);
    const done = await alreadyDelivered(em, msg.tenantId, ann.id, slice);
    return { ann, todo: slice.filter((u) => !done.has(u)), already: done.size };
  });
  if (!loaded) return { sent: 0, already: 0, failed: 0, lost: 0 };
  const { ann, todo } = loaded;

  const translations = ann.translations ?? {};
  const academy = Object.keys(translations).length ? await academyOf(msg.tenantId) : null;
  // ACA-2242: the batch's languages are read in one call each (batch-reads.ts, fanout.ts), not
  // one lookup per recipient.
  const intents = await withBatchScope(msg.tenantId, async () => {
    const users = todo.map((raw) => toPublicId("user", raw));
    if (academy) await prefetchPeople(msg.tenantId, users);
    return Promise.all(
      users.map(async (userId) => {
        // Each recipient gets their language's translation when there is one.
        const translation = academy
          ? translations[await recipientLocale(msg.tenantId, userId, academy)]
          : undefined;
        return notificationIntent("announcements", "announcement", {
          dedupeKey: `announcement:${ann.id}:${userId}`,
          recipientUserId: userId,
          title: translation?.title ?? ann.title,
          body: translation?.body ?? ann.body,
          createdAt: ann.createdAt.toISOString(),
          channels: [...ann.channels] as NotificationChannel[],
          data: { announcementId: ann.id },
        });
      }),
    );
  });
  let sent = 0;
  let failed = 0;
  let lastCode = "";
  const lost: { raw: string; code: string }[] = [];
  // The whole batch in one go (inbox and delivery rows in one transaction; the sends go to the
  // bulk dispatch lane). Should the batch throw, each recipient is tried on its own, so one
  // recipient's failure never holds back the others.
  let oneByOne = Boolean(opts.deliver);
  if (!oneByOne && intents.length) {
    try {
      await deliverIntents(msg.tenantId, intents, now, { lanes: true });
      sent = intents.length;
    } catch (e) {
      lastCode = errCode(e);
      oneByOne = true;
    }
  }
  if (oneByOne)
    for (const [i, raw] of todo.entries()) {
      try {
        await deliver(msg.tenantId, intents[i]!);
        sent++;
      } catch (e) {
        lastCode = errCode(e);
        if (opts.final || isPermanent(e)) lost.push({ raw, code: lastCode });
        else failed++;
      }
    }
  for (const code of new Set(lost.map((l) => l.code)))
    await withTenant(orm, { tenantID: msg.tenantId }, (em) =>
      recordLost(
        em,
        msg.tenantId,
        ann,
        lost.filter((l) => l.code === code).map((l) => l.raw),
        code,
        new Date(),
      ),
    );
  await withTenant(orm, { tenantID: msg.tenantId }, (em) => completeIfDone(em, msg.tenantId, ann));
  if (failed || lost.length) {
    // Ids, counts and a code only: never a recipient, title, body or ORM message.
    warn("announcement fan-out batch had failures", {
      announcementId: ann.id,
      from: msg.from,
      to: msg.to,
      failed,
      lost: lost.length,
      error: lastCode,
    });
  }
  if (failed)
    throw new Error(`announcement ${ann.id}: ${failed} of ${todo.length} recipients failed`);
  return { sent, already: loaded.already, failed, lost: lost.length };
}

/** Must equal the subscription's `maxRetries` (Encore needs a literal there). */
const FANOUT_MAX_RETRIES = 6;

export const _announcementFanout = new Subscription(
  announcementFanout,
  "notifications-announcement-fanout",
  {
    handler: async (msg) => {
      // Attempt count per batch (cache; a lost count only means one more retry, and the sweeper
      // is the backstop). Encore does not hand the handler its attempt number.
      const attempt = await fanoutAttempts
        .increment({ tenant: msg.tenantId, announcement: msg.announcementId, from: msg.from }, 1)
        .catch(() => 0);
      await fanOutBatch(msg, { final: attempt >= FANOUT_MAX_RETRIES });
    },
    // Two batches at a time per instance: the sends share the notifications database with
    // everything else. A batch of 50 is 10–25 s; the deadline leaves room for a slow provider.
    // Six retries spread over about ten minutes, well inside the 30 minutes after which the
    // sweeper gives a stalled announcement up.
    maxConcurrency: 2,
    ackDeadline: "5m",
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 6 },
  },
);

/**
 * Hands one `scheduled` announcement to the background: claims it (status → `sending`, or `sent`
 * with nobody to send to) FIRST and publishes its batches after, so a fast batch can never finish
 * before the status changes and `completeIfDone` always sees it. If the publish fails the claim is
 * undone (`scheduled`), and the deliveries cron retries within a minute. Returns the resulting
 * status, or null when another caller (the cron, the create request) already claimed it.
 */
export async function startFanOut(
  tenantId: string,
  announcementId: string,
  recipients: number,
): Promise<"sending" | "sent" | "scheduled" | null> {
  const orm = await getOrm();
  const annUuid = fromPublicId("announcement", announcementId);
  const claimed = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE announcements SET status = ?, sending_since = now()
        WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'scheduled'
        RETURNING id::text AS id`,
      [recipients > 0 ? "sending" : "sent", tenantUuid(tenantId), annUuid],
    ),
  );
  if (!claimed.length) return null;
  if (recipients === 0) return "sent";
  try {
    await publishAnnouncementFanOut(tenantId, announcementId, recipients);
    return "sending";
  } catch (e) {
    warn("announcement fan-out not published; the deliveries cron retries", {
      announcementId,
      error: errCode(e),
    });
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE announcements SET status = 'scheduled', sending_since = NULL
          WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'sending'`,
        [tenantUuid(tenantId), annUuid],
      ),
    );
    return "scheduled";
  }
}

/** Releases this academy's due `scheduled` announcements (the deliveries cron), one claim each. */
export async function releaseDueAnnouncements(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const due = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ id: string; recipients: number }[]>(
      `SELECT id::text AS id, recipients FROM announcements
        WHERE tenant_id = ?::uuid AND status = 'scheduled' AND send_at <= ?::timestamptz`,
      [tenantUuid(tenantId), now.toISOString()],
    ),
  );
  let released = 0;
  for (const ann of due) {
    const r = await startFanOut(
      tenantId,
      toPublicId("announcement", ann.id),
      Number(ann.recipients),
    );
    if (r === "sending" || r === "sent") released++;
  }
  return released;
}

/** An announcement still `sending` this long after its last batch is given up (ACA-2134). */
export const STUCK_AFTER_MS = 30 * 60_000;

/**
 * The sweeper (deliveries cron): an announcement still `sending` 30 minutes after its last
 * activity (the release or its latest batch start, or its newest inbox row) becomes `sent_with_failures`. Each recipient
 * still without an inbox row is recorded lost (a failed delivery row, code `fanout_timeout`), so
 * the failures are counted in the progress and listed in the delivery log. Returns how many
 * announcements it gave up.
 */
export async function sweepStuckAnnouncements(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const cutoff = new Date(now.getTime() - STUCK_AFTER_MS);
  const stuck = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM announcements
        WHERE tenant_id = ?::uuid AND status = 'sending'
          AND COALESCE(sending_since, send_at) <= ?::timestamptz`,
      [tenantUuid(tenantId), cutoff.toISOString()],
    ),
  );
  let swept = 0;
  for (const row of stuck) {
    const announcementId = toPublicId("announcement", row.id);
    const missing = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const ann = await em.findOne(AnnouncementRow, { id: announcementId as never });
      if (!ann || ann.status !== "sending") return null;
      // Newer activity than the cutoff: a batch is still working on it.
      const [last] = await em.execute<{ at: Date | null }[]>(
        `SELECT max(created_at) AS at FROM notifications
          WHERE tenant_id = ?::uuid AND category = 'announcements' AND data->>'announcementId' = ?`,
        [tenantUuid(tenantId), announcementId],
      );
      if (last?.at && new Date(last.at).getTime() > cutoff.getTime()) return null;
      const users = await em.execute<{ u: string }[]>(
        `SELECT u::text AS u FROM unnest(?::uuid[]) AS u
          WHERE NOT EXISTS (SELECT 1 FROM notifications n
                             WHERE n.tenant_id = ?::uuid AND n.category = 'announcements'
                               AND n.data->>'announcementId' = ? AND n.recipient_user_id = u)`,
        [`{${ann.recipientIds.join(",")}}`, tenantUuid(tenantId), announcementId],
      );
      const lost = await recordLost(
        em,
        tenantId,
        ann,
        users.map((x) => x.u),
        "fanout_timeout",
        now,
      );
      // Everyone now has a row: the status follows (sent_with_failures when any was lost).
      await completeIfDone(em, tenantId, ann);
      return lost;
    });
    if (missing === null) continue;
    swept++;
    warn("announcement fan-out stalled; given up", { announcementId, lost: missing });
  }
  return swept;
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
            count(d.id) FILTER (WHERE d.status NOT IN ('queued', 'sending', 'failed', 'bounced', 'skipped'))::int AS delivered,
            count(d.id) FILTER (WHERE d.status IN ('queued', 'sending'))::int AS pending,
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

export interface DeliveryCycleSteps {
  release: (tenantId: string) => Promise<number>;
  sweep: (tenantId: string) => Promise<number>;
  reap: (tenantId: string) => Promise<number>;
  dispatch: (tenantId: string) => Promise<number>;
}

/**
 * One academy's turn of the deliveries cron. Each step has its own try/catch, so one failing step
 * (a bad announcement row, say) never stops the others, and above all never stops the dispatch of
 * due deliveries. A failure is logged by step and error code, never by message. Returns the
 * announcements released and the deliveries attempted.
 */
export async function runDeliveryCycle(
  tenantId: string,
  steps: Partial<DeliveryCycleSteps> = {},
): Promise<{ announcements: number; attempted: number }> {
  const s: DeliveryCycleSteps = {
    release: (t) => releaseDueAnnouncements(t),
    sweep: (t) => sweepStuckAnnouncements(t),
    // The reaper, then the report of emergency pushes that failed for good (ACA-2242): a re-send
    // that failed in the last cycle's dispatch is reported here, within a minute.
    reap: async (t) => {
      const n = await reapInterruptedDeliveries(t);
      await reportUndeliveredEmergencies(t).catch((e: unknown) =>
        error("emergency delivery report failed; retried next cycle", {
          tenant: t,
          error: errLabel(e),
        }),
      );
      return n;
    },
    // Urgent rows first (safeguarding), then every due row in priority order: the backstop for the
    // dispatch lanes (ACA-2242).
    dispatch: async (t) =>
      (await dispatchDue(t, { lane: "urgent", batch: 25, concurrency: 5 })) +
      (await dispatchDue(t, { batch: 25, concurrency: 5 })),
    ...steps,
  };
  const step = async (name: keyof DeliveryCycleSteps): Promise<number> => {
    try {
      return await s[name](tenantId);
    } catch (e) {
      error("deliveries cron step failed", { step: name, tenant: tenantId, error: errLabel(e) });
      return 0;
    }
  };
  const announcements = await step("release");
  await step("sweep");
  await step("reap");
  const attempted = await step("dispatch");
  return { announcements, attempted };
}
