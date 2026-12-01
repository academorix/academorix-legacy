import {
  messageIntents,
  messageRetainUntil,
  validateMessage,
  type ParticipantKind,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { info } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import {
  whatsappInbound,
  type WhatsAppInboundV1,
} from "../../../../../../../platform/notifications/src/infra/topics";
import { notify } from "../actions/api.action";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { messagingOnForAcademy } from "../functions/gate.function";
import { MemberRow, MessageRow, ThreadRow } from "../../../database/entities/entities";
import { asAcademy, lapsedAthleteMembers } from "../functions/own-member.function";
import { getOrm } from "../../../database/orm";
import { unarchiveForNewMessage } from "../functions/unarchive.function";

/*
 * Inbound WhatsApp (backlog 13.6). A reply from a guardian / adult athlete is appended to the
 * latest direct thread they are a member of. It never opens a thread: a thread's members, the
 * guardian copy on staff <-> under-18 threads and the 7y / 2y retention are fixed when staff start
 * it, and a reply only inherits them. No such thread (or a broadcast / invalid text) -> dropped.
 */
export async function onWhatsappInbound(msg: WhatsAppInboundV1): Promise<void> {
  // The Oryx pilot has two-way messaging off (D2, ACA-2011): drop the reply, store nothing.
  if (!(await messagingOnForAcademy(msg.tenantId))) {
    info("messaging: whatsapp reply dropped (messaging is off for this academy)");
    return;
  }
  const key = { tenant: msg.tenantId, op: "waInbound", key: sha256Hex(msg.dedupeKey) };
  // Best-effort dedupe for at-least-once delivery (the cache can evict; a repeat is harmless).
  if (await idempotencyStore.get(key).catch(() => undefined)) return;
  const intents = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    // G-1: a stored athlete login under 13 is no member (asked as the academy: no caller here).
    const as = asAcademy(msg.tenantId);
    const rows = await em.find(MemberRow, { userId: msg.senderUserId as never });
    const lapsed = (await lapsedAthleteMembers(rows, as)).has(msg.senderUserId);
    const mine = lapsed ? rows.filter((m) => m.kind !== "athlete") : rows;
    if (mine.length === 0) return null;
    const t = await em.findOne(
      ThreadRow,
      { id: { $in: mine.map((m) => m.threadId as never) }, kind: "direct" },
      { orderBy: { lastMessageAt: "desc" } },
    );
    const me = mine.find((m) => m.threadId === t?.id);
    if (!t || !me || validateMessage(msg.text, [])) return null;
    const at = new Date(msg.occurredAt);
    const m = em.create(MessageRow, {
      id: newPublicId("message") as never,
      tenantId: msg.tenantId as never,
      threadId: t.id as never,
      senderUserId: msg.senderUserId as never,
      senderKind: me.kind,
      senderName: me.name,
      body: msg.text.trim(),
      attachments: [],
      sentAt: at,
      retainUntil: new Date(messageRetainUntil(at.toISOString(), t.involvesMinor)),
    });
    t.lastMessageAt = at;
    me.lastReadAt = at;
    const members = await em.find(MemberRow, { threadId: t.id as never });
    // A reply brings the thread back for every member who archived it (ACA-449).
    const unarchived = unarchiveForNewMessage(members);
    const gone = await lapsedAthleteMembers(members, as);
    await em.flush();
    // Content is not copied into the audit chain: the message store is the evidence.
    await recordSystemAudit(msg.tenantId, "whatsapp-inbound", {
      action: "message.sent",
      scopePath: "",
      dedupeKey: msg.dedupeKey,
      target: {
        type: "message",
        id: m.id,
        label: null,
        parent: { type: "message_thread", id: t.id },
      },
      changes: [
        { field: "channel", after: "whatsapp", class: "internal" },
        { field: "length", after: m.body.length, class: "internal" },
        ...(unarchived
          ? [{ field: "unarchived", after: unarchived, class: "internal" as const }]
          : []),
      ],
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
        senderUserId: msg.senderUserId as never,
        body: m.body,
        attachments: [],
        sentAt: at.toISOString(),
      },
      senderName: me.name,
    });
  });
  if (!intents) {
    info("messaging: whatsapp reply dropped (no direct thread, or invalid text)");
    return;
  }
  await notify(intents);
  await idempotencyStore.set(key, { body: "1" }).catch(() => undefined);
}

export const _whatsappInbound = new Subscription(whatsappInbound, "messaging-whatsapp-inbound", {
  handler: onWhatsappInbound,
});
