/**
 * Inbound WhatsApp (backlog 13.6) and the held-reply replay (ACA-2889).
 *
 * A reply from a guardian / adult athlete is appended to the latest direct thread they are a
 * member of. It never opens a thread: a thread's members, the guardian copy on staff <-> under-18
 * threads and the 7y / 2y retention are fixed when staff start it, and a reply only inherits them.
 * No such thread (or a broadcast / invalid text) -> dropped.
 *
 * While the `messages` module is closed for the academy (a stored OFF, the global kill switch, or
 * nothing known while config can't answer: `messages` is `whenUnknown: "closed"`) a reply is never
 * dropped: it is HELD in `inbound_dead_letters` (migration 9) with the thread it would have gone
 * to, shown to nobody and notified to nobody. When the gate is open again the held replies are
 * replayed into their threads through the same insert path as a live reply (`appendReply`), in
 * received order, exactly once (keyed by the provider message id): on the academy's next inbound
 * reply, before that reply, and by the `messaging-inbound-replay` sweep every 5 minutes. The rules
 * live in inbound-replay.ts; this file is their store (one academy, one transaction, RLS) and gate.
 * Every inbound transaction of an academy takes the same advisory lock, so a hold, a live reply
 * and a replay never interleave. A live reply's provider id is kept too (a row with no body), so a
 * redelivery of it after the gate closes is never held and replayed a second time. Audit: ids and counts only (`message.held`, `message.sent` with
 * `replayed`, `message.replayed`); a body never enters the audit chain or a log line.
 *
 * The automatic reply (rule 6, ACA-2889 follow-up): while the gate is closed by the academy's own
 * stored OFF (the shared gate's reason "academy_off", messagingVerdictForAcademy; never an outage,
 * an unknown state or the kill switch), a held reply's sender gets one generic reply ("This
 * academy isn't receiving messages here right now...", the notifications text catalogue), at most
 * once per 24 hours. The held row is the ledger (`auto_replied_at`, migration 10); the send goes
 * through notifications' WhatsApp path (`inboundAutoReply`) after the commit, on the channel the
 * reply came in on, keyed per sender and window. Its audit is a field on `message.held`
 * (`autoReply`), ids and counts only.
 */
import {
  messageIntents,
  messageRetainUntil,
  validateMessage,
  type ParticipantKind,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError, info } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications } from "~encore/clients";

import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import type { AuditFieldChangeV1 } from "../../../../../../platform/audit/src/infra/topics";
import {
  whatsappInbound,
  type WhatsAppInboundV1,
} from "../../../../../../platform/notifications/src/infra/topics";
import { notify } from "../actions/api.action";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { assertFakesAllowed } from "../../../../../../platform/service-kit/provider-mode";
import { messagingVerdictForAcademy } from "../functions/gate.function";
import {
  DeadLetterRow,
  MemberRow,
  MessageRow,
  ThreadRow,
  type Member,
  type Thread,
} from "../../../database/entities/entities";
import {
  inboundGate,
  receiveInbound,
  sweepAcademy,
  type AutoReply,
  type HeldReply,
  type InboundPort,
  type InboundReply,
  type InboundStore,
} from "../functions/inbound-replay";
import { asAcademy, lapsedAthleteMembers } from "../functions/own-member.function";
import { getOrm } from "../../../database/orm";
import { unarchiveForNewMessage } from "../functions/unarchive.function";

/** The system name on audit events written here. */
const SYSTEM = "whatsapp-inbound";

/** The channel stored on a held reply. */
const CHANNEL = "whatsapp";

/** Where a reply goes: the direct thread and the sender's membership of it. */
interface ReplyTarget {
  thread: Thread;
  me: Member;
}

/** What an append yields: the notifications to send once the transaction commits. */
type Intents = ReturnType<typeof messageIntents>;

/**
 * Where a reply goes now, as the live path decides it: invalid text -> nowhere; the sender's
 * memberships (a lapsed under-13 athlete login is no member, G-1); the pinned thread when it is
 * still one of the sender's direct threads, else their latest direct thread.
 */
async function resolveTarget(
  em: EntityManager,
  tenantId: string,
  reply: InboundReply,
  pinnedThreadId: string | null,
): Promise<ReplyTarget | null> {
  if (validateMessage(reply.text, [])) return null;
  // G-1: a stored athlete login under 13 is no member (asked as the academy: no caller here).
  const as = asAcademy(tenantId);
  const rows = await em.find(MemberRow, { userId: reply.senderUserId as never });
  const lapsed = (await lapsedAthleteMembers(rows, as)).has(reply.senderUserId);
  const mine = lapsed ? rows.filter((m) => m.kind !== "athlete") : rows;
  if (mine.length === 0) return null;
  const pinnedMe = pinnedThreadId ? mine.find((m) => m.threadId === pinnedThreadId) : undefined;
  if (pinnedMe) {
    const pinned = await em.findOne(ThreadRow, { id: pinnedMe.threadId, kind: "direct" });
    if (pinned) return { thread: pinned, me: pinnedMe };
  }
  const thread = await em.findOne(
    ThreadRow,
    { id: { $in: mine.map((m) => m.threadId as never) }, kind: "direct" },
    { orderBy: { lastMessageAt: "desc" } },
  );
  const me = mine.find((m) => m.threadId === thread?.id);
  return thread && me ? { thread, me } : null;
}

/**
 * The insert path of every inbound reply, live or replayed: the message (its sent time is when the
 * provider received it; `heldId`, a replay, is the id it takes), the thread's last-message time and
 * the sender's read mark (never moved back by an older replay), the archive marks cleared, and one
 * `message.sent` audit (ids and counts; the body stays in the message store).
 */
async function appendReply(
  em: EntityManager,
  tenantId: string,
  reply: InboundReply,
  { thread: t, me }: ReplyTarget,
  heldId: string | null,
): Promise<Intents> {
  const at = reply.receivedAt;
  const m = em.create(MessageRow, {
    id: (heldId ?? newPublicId("message")) as never,
    tenantId: tenantId as never,
    threadId: t.id as never,
    senderUserId: reply.senderUserId as never,
    senderKind: me.kind,
    senderName: me.name,
    body: reply.text.trim(),
    attachments: [],
    sentAt: at,
    retainUntil: new Date(messageRetainUntil(at.toISOString(), t.involvesMinor)),
  });
  if (new Date(t.lastMessageAt).getTime() < at.getTime()) t.lastMessageAt = at;
  if (!me.lastReadAt || new Date(me.lastReadAt).getTime() < at.getTime()) me.lastReadAt = at;
  const members = await em.find(MemberRow, { threadId: t.id as never });
  // A reply brings the thread back for every member who archived it (ACA-449).
  const unarchived = unarchiveForNewMessage(members);
  const as = asAcademy(tenantId);
  const gone = await lapsedAthleteMembers(members, as);
  await em.flush();
  const changes: AuditFieldChangeV1[] = [
    { field: "channel", after: CHANNEL, class: "internal" },
    { field: "length", after: m.body.length, class: "internal" },
  ];
  if (heldId) changes.push({ field: "replayed", after: true, class: "internal" });
  if (unarchived) changes.push({ field: "unarchived", after: unarchived, class: "internal" });
  // Content is not copied into the audit chain: the message store is the evidence.
  await recordSystemAudit(tenantId, SYSTEM, {
    action: "message.sent",
    scopePath: "",
    dedupeKey: reply.providerMessageId,
    target: {
      type: "message",
      id: m.id,
      label: null,
      parent: { type: "message_thread", id: t.id },
    },
    changes,
  });
  return messageIntents({
    thread: {
      id: t.id as never,
      subject: t.subject,
      members: members
        .filter((x) => !gone.has(x.userId as string))
        .map((x) => ({
          userId: x.userId as never,
          kind: x.kind as ParticipantKind,
          name: x.name,
          addedBy: x.addedBy as never,
          minor: x.minor,
        })),
      athleteIds: t.athleteIds as never,
    },
    message: {
      id: m.id as never,
      senderUserId: reply.senderUserId as never,
      body: m.body,
      attachments: [],
      sentAt: at.toISOString(),
    },
    senderName: me.name,
  });
}

/** One academy's dead-letter store inside the transaction `em` belongs to (RLS-scoped). */
export function inboundStore(
  em: EntityManager,
  tenantId: string,
): InboundStore<ReplyTarget, Intents> {
  const tenant = fromPublicId("tenant", tenantId);
  /**
   * One row per provider id (unique per academy): a held reply with its body, or (`body` null) a
   * live reply's id remembered as already replayed. False when the provider id was already kept.
   */
  const keep = async (
    reply: InboundReply,
    thread: Thread,
    id: string,
    body: string | null,
    autoReplyAt: Date | null,
  ) => {
    const at = reply.receivedAt.toISOString();
    const inserted = await em.execute<{ id: string }[]>(
      `INSERT INTO inbound_dead_letters
         (id, tenant_id, channel, provider_message_id, thread_id, sender_user_id, body,
          received_at, held_at, replayed_at, retain_until, auto_replied_at)
       VALUES (?::uuid, ?::uuid, ?, ?, ?::uuid, ?::uuid, ?, ?::timestamptz, clock_timestamp(),
               CASE WHEN ?::text IS NULL THEN clock_timestamp() END, ?::timestamptz,
               ?::timestamptz)
       ON CONFLICT (tenant_id, provider_message_id) DO NOTHING
       RETURNING id::text AS id`,
      [
        fromPublicId("message", id),
        tenant,
        CHANNEL,
        reply.providerMessageId,
        fromPublicId("thread", String(thread.id)),
        fromPublicId("user", reply.senderUserId),
        body,
        at,
        body,
        messageRetainUntil(at, thread.involvesMinor),
        autoReplyAt ? autoReplyAt.toISOString() : null,
      ],
    );
    return inserted.length > 0;
  };
  return {
    resolve: (reply, pinned) => resolveTarget(em, tenantId, reply, pinned),
    hold: async (reply, { thread }, autoReplyAt) => {
      const id = newPublicId("message");
      if (!(await keep(reply, thread, id, reply.text.trim(), autoReplyAt))) return false;
      await recordSystemAudit(tenantId, SYSTEM, {
        action: "message.held",
        scopePath: "",
        dedupeKey: `held:${reply.providerMessageId}`,
        target: {
          type: "message",
          id,
          label: null,
          parent: { type: "message_thread", id: String(thread.id) },
        },
        changes: [
          { field: "channel", after: CHANNEL, class: "internal" },
          { field: "length", after: reply.text.trim().length, class: "internal" },
          // Rule 6: the sender is answered automatically (the words are the catalogue's).
          ...(autoReplyAt ? [{ field: "autoReply", after: true, class: "internal" as const }] : []),
        ],
      });
      return true;
    },
    autoRepliedSince: async (senderUserId, since) => {
      const rows = await em.execute<{ n: number }[]>(
        `SELECT 1 AS n FROM inbound_dead_letters
          WHERE tenant_id = ?::uuid AND sender_user_id = ?::uuid
            AND auto_replied_at > ?::timestamptz
          LIMIT 1`,
        [tenant, fromPublicId("user", senderUserId), since.toISOString()],
      );
      return rows.length > 0;
    },
    remember: async (reply, { thread }) => {
      await keep(reply, thread, newPublicId("message"), null, null);
    },
    seen: async (providerMessageId) => (await em.count(DeadLetterRow, { providerMessageId })) > 0,
    pending: async () => {
      const rows = await em.find(DeadLetterRow, { replayedAt: null });
      const held: HeldReply[] = [];
      for (const r of rows)
        if (typeof r.body === "string")
          held.push({
            id: String(r.id),
            providerMessageId: r.providerMessageId,
            senderUserId: String(r.senderUserId),
            text: r.body,
            receivedAt: new Date(r.receivedAt),
            threadId: r.threadId ? String(r.threadId) : null,
            heldAt: new Date(r.heldAt),
          });
      return held;
    },
    append: (reply, target, heldId) => appendReply(em, tenantId, reply, target, heldId),
    markReplayed: async (heldId) => {
      await em.execute(
        `UPDATE inbound_dead_letters SET replayed_at = clock_timestamp(), body = NULL
          WHERE tenant_id = ?::uuid AND id = ?::uuid AND replayed_at IS NULL`,
        [tenant, fromPublicId("message", heldId)],
      );
    },
    noteReplayed: async (count, waiting) => {
      await recordSystemAudit(tenantId, SYSTEM, {
        action: "message.replayed",
        scopePath: "",
        target: { type: "message", id: "held-replies", label: `${count} replies` },
        changes: [
          { field: "count", after: count, class: "internal" },
          { field: "waiting", after: waiting, class: "internal" },
          { field: "channel", after: CHANNEL, class: "internal" },
        ],
      });
    },
  };
}

/**
 * The academy's gate and its store in one transaction under the academy's inbound lock
 * (transaction-scoped: released on commit or rollback).
 */
export function inboundPort(tenantId: string): InboundPort<ReplyTarget, Intents> {
  return {
    gate: async () => inboundGate(await messagingVerdictForAcademy(tenantId)),
    now: () => new Date(),
    transaction: async (work) =>
      withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
        await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
          `messaging-inbound:${fromPublicId("tenant", tenantId)}`,
        ]);
        return work(inboundStore(em, tenantId));
      }),
  };
}

/** The notifications of what a transaction appended, in order, once it has committed. */
async function notifyAll(placed: readonly Intents[]): Promise<void> {
  for (const intents of placed) await notify(intents);
}

/** What notifications answered for one automatic reply (never the number or the words). */
type AutoReplyStatus = "sent" | "failed" | "bounced" | "skipped";

/** Sends one automatic reply through notifications' outbound path (rule 6). */
type AutoReplySender = (tenantId: string, r: AutoReply) => Promise<AutoReplyStatus>;

const viaNotifications: AutoReplySender = async (tenantId, r) =>
  (
    await notifications.inboundAutoReply({
      tenantId,
      recipientUserId: r.senderUserId,
      channel: CHANNEL,
      idempotencyKey: r.idempotencyKey,
    })
  ).status;

let autoReplySender: AutoReplySender = viaNotifications;

/**
 * Tests only (`encore test` and previews): record the automatic replies instead of sending them;
 * `undefined` restores notifications' path.
 */
export function setAutoReplySenderForTests(sender: AutoReplySender | undefined): void {
  if (sender) assertFakesAllowed("setAutoReplySenderForTests");
  autoReplySender = sender ?? viaNotifications;
}

/**
 * The automatic reply decided with a hold, after the commit (rule 6). A failure is logged with
 * the status only and never retried here: the ledger already counts the window, so a sender is
 * never answered twice (at most once, by design).
 */
async function sendAutoReply(tenantId: string, r: AutoReply): Promise<void> {
  try {
    const status = await autoReplySender(tenantId, r);
    info("messaging: automatic reply to a held whatsapp reply", { status });
  } catch (e) {
    logError("messaging: automatic reply not sent", {
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

/**
 * One inbound WhatsApp reply (`whatsapp-inbound`, at-least-once): closed gate -> held; open ->
 * the academy's held replies first, then this one (unless its provider id was seen before). The
 * notifications of what was appended go out after the transaction commits.
 */
export async function onWhatsappInbound(msg: WhatsAppInboundV1): Promise<void> {
  const key = { tenant: msg.tenantId, op: "waInbound", key: sha256Hex(msg.dedupeKey) };
  // Best-effort dedupe for at-least-once delivery (the cache can evict; the dead-letter table's
  // provider id is the durable key for every reply that was ever held).
  const cached = Boolean(await idempotencyStore.get(key).catch(() => undefined));
  const r = await receiveInbound(
    inboundPort(msg.tenantId),
    {
      providerMessageId: msg.dedupeKey,
      senderUserId: msg.senderUserId,
      text: msg.text,
      receivedAt: new Date(msg.occurredAt),
    },
    cached,
  );
  await notifyAll(r.placed);
  if (!r.open) {
    // Closed: held (never lost) or, as the live path would, dropped. Nothing shown, no member
    // told; the sender alone gets the automatic reply when the academy's own OFF closed it.
    info(`messaging: whatsapp reply ${r.live} (messaging is closed for this academy)`);
    if (r.autoReply) await sendAutoReply(msg.tenantId, r.autoReply);
    return;
  }
  if (r.replayed > 0)
    info("messaging: held replies replayed", { count: r.replayed, waiting: r.waiting });
  if (r.live === "dropped")
    info("messaging: whatsapp reply dropped (no direct thread, or invalid text)");
  if (r.live === "appended") await idempotencyStore.set(key, { body: "1" }).catch(() => undefined);
}

/** The subscription to notifications' `whatsapp-inbound` topic. */
export const _whatsappInbound = new Subscription(whatsappInbound, "messaging-whatsapp-inbound", {
  handler: onWhatsappInbound,
});

/** How many replies an academy holds now (pending replay). */
async function heldCount(tenantId: string): Promise<number> {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.count(DeadLetterRow, { replayedAt: null }),
  );
}

/**
 * The replay sweep (ACA-2889): for every academy that holds replies and whose gate is open again,
 * replay them into their threads (in received order, exactly once). Academies still closed keep
 * theirs. Counts only in the answer and the logs. Exported for the Encore suite.
 */
export async function replayAllHeld(): Promise<{
  tenants: number;
  replayed: number;
  waiting: number;
  closed: number;
}> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every tenant for the cron
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  const out = { tenants: 0, replayed: 0, waiting: 0, closed: 0 };
  for (const row of rows) {
    const tenantId = toPublicId("tenant", row.tenant_id);
    try {
      const r = await sweepAcademy(inboundPort(tenantId), () => heldCount(tenantId));
      out.tenants++;
      if (!r) {
        out.closed++;
        continue;
      }
      await notifyAll(r.placed);
      out.replayed += r.placed.length;
      out.waiting += r.waiting;
    } catch (e) {
      logError("messaging: held reply replay failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  if (out.replayed > 0 || out.waiting > 0) info("messaging: held reply sweep", { ...out });
  return out;
}

/** The sweep as a private endpoint, for the cron below. */
export const replayHeldReplies = api(
  { expose: false, method: "POST", path: "/internal/messaging/inbound/replay" },
  async (): Promise<{ tenants: number; replayed: number; waiting: number; closed: number }> =>
    replayAllHeld(),
);

/** Every 5 minutes: the replay sweep (a held reply waits at most that long after reopening). */
export const _inboundReplay = new CronJob("messaging-inbound-replay", {
  title: "Replay inbound replies held while messaging was closed, once it is open again",
  every: "5m",
  endpoint: replayHeldReplies,
});
