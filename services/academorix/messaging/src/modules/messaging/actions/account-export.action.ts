import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { EditRow, MemberRow, MessageRow, ThreadRow } from "../../../database/entities/entities";
import { myMembers } from "../functions/own-member.function";
import { getOrm } from "../../../database/orm";

/*
 * The account data export's part from messaging (spec 057 V.30): for one academy, every thread
 * the member belongs to and every message in it — the ones they sent and the ones they received —
 * with the member's own read / mute / pin / archive state. Called by identity's export job only,
 * for the member's own request; tenant and user come from the job (never a client) and only
 * threads where the member is a member are read, so another family's thread is never touched.
 * Attachments are listed by name, type and size only (never a URL). Messages hidden for the
 * member are still included: the export is the full record they took part in. Replies the member
 * sent that are still held while messaging is closed for the academy (ACA-2889) are listed apart,
 * as `heldReplies`: their own words, which no other member sees until the replay. The audit
 * records nothing here (bodies never enter the audit chain); identity audits the export itself.
 */

export interface AccountMessagingExportWire {
  threads: {
    id: string;
    kind: string;
    subject: string;
    createdAt: string;
    members: { name: string; kind: string }[];
    state: {
      lastReadAt: string | null;
      mutedUntil: string | null;
      pinnedAt: string | null;
      archivedAt: string | null;
    };
    messages: {
      id: string;
      direction: "sent" | "received";
      senderName: string;
      sentAt: string;
      body: string;
      /** The newest edit's body when the message was edited (the original stays in `body`). */
      editedBody: string | null;
      attachments: { name: string; mime: string; sizeBytes: number }[];
    }[];
  }[];
  /** The member's own inbound replies still held (not yet in a thread), oldest first. */
  heldReplies: { id: string; channel: string; receivedAt: string; body: string }[];
}

export const accountExportInternal = api(
  { expose: false, method: "POST", path: "/internal/messaging/account-export" },
  async (req: {
    tenantId: string;
    userId: string;
    /** identity's export id (kept for symmetry with the other services' parts). */
    exportId: string;
  }): Promise<AccountMessagingExportWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("user", req.userId);
      const a = {
        ...authAs({ tenantID: req.tenantId, userID: req.userId, name: "Account data export" }),
        tenantID: req.tenantId,
      };
      return withTenant(await getOrm(), a, async (em) => {
        const held = await em.execute<
          { id: string; channel: string; received_at: Date | string; body: string }[]
        >(
          `SELECT id::text AS id, channel, received_at, body FROM inbound_dead_letters
            WHERE tenant_id = ?::uuid AND sender_user_id = ?::uuid
              AND replayed_at IS NULL AND body IS NOT NULL
            ORDER BY received_at, held_at, id`,
          [fromPublicId("tenant", req.tenantId), fromPublicId("user", req.userId)],
        );
        const heldReplies = held.map((h) => ({
          id: toPublicId("message", h.id),
          channel: h.channel,
          receivedAt: new Date(h.received_at).toISOString(),
          body: h.body,
        }));
        // G-1: a stored athlete login under 13 exports none of those threads (own-member.ts).
        const mine = await myMembers(em, req.userId, null, undefined, { authData: a });
        if (mine.length === 0) return { threads: [], heldReplies };
        const threadIds = mine.map((m) => m.threadId as string);
        const where = { threadId: { $in: threadIds as never[] } };
        const threads = await em.find(
          ThreadRow,
          { id: { $in: threadIds as never[] } },
          { orderBy: { createdAt: "asc" } },
        );
        const members = await em.find(MemberRow, where);
        const messages = await em.find(MessageRow, where, { orderBy: { sentAt: "asc" } });
        const edits = messages.length
          ? await em.find(
              EditRow,
              { messageId: { $in: messages.map((m) => m.id) as never[] } },
              { orderBy: { editedAt: "asc" } },
            )
          : [];
        const latestEdit = new Map<string, string>();
        for (const e of edits) latestEdit.set(e.messageId as string, e.body);
        const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
        return {
          threads: threads.map((t) => {
            const own = mine.find((m) => m.threadId === t.id);
            return {
              id: t.id as string,
              kind: t.kind,
              subject: t.subject,
              createdAt: new Date(t.createdAt).toISOString(),
              members: members
                .filter((m) => m.threadId === t.id)
                .map((m) => ({ name: m.name, kind: m.kind })),
              state: {
                lastReadAt: iso(own?.lastReadAt),
                mutedUntil: iso(own?.mutedUntil),
                pinnedAt: iso(own?.pinnedAt),
                archivedAt: iso(own?.archivedAt),
              },
              messages: messages
                .filter((m) => m.threadId === t.id)
                .map((m) => ({
                  id: m.id as string,
                  direction:
                    m.senderUserId === req.userId ? ("sent" as const) : ("received" as const),
                  senderName: m.senderName,
                  sentAt: new Date(m.sentAt).toISOString(),
                  body: m.body,
                  editedBody: latestEdit.get(m.id as string) ?? null,
                  attachments: m.attachments.map((x) => ({
                    name: x.name,
                    mime: x.mime,
                    sizeBytes: x.sizeBytes,
                  })),
                })),
            };
          }),
          heldReplies,
        };
      });
    }),
);
