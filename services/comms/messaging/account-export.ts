import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { authAs } from "../../lib/synthetic-auth";
import { recordAudit } from "./audit-publish";
import { EditRow, MemberRow, MessageRow, ReactionRow, ThreadRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The account data export's part from messaging (spec 057 V.30): for one academy, the
 * conversations the member is in (subject, kind, their read mark) and the messages THEY sent,
 * with every revision and their own reactions. Other members' bodies are never included (they
 * are those people's data), nor anything reached through safeguarding oversight: only threads
 * the member belongs to. Called by identity's export job only; tenant and user come from that
 * job, never a client. Audited once per academy as `record.exported`.
 */

/** Bounds per academy so one export stays small on the 512 MiB instance. */
// shortcut: bounded, not streamed — the file is built in memory; stream per section if exports outgrow this.
export const EXPORT_LIMITS = { threads: 2_000, messages: 5_000 } as const;

export interface AccountMessagesExportWire {
  threads: {
    id: string;
    kind: string;
    subject: string;
    joinedAs: string;
    createdAt: string;
    lastMessageAt: string;
    lastReadAt: string | null;
    archivedAt: string | null;
  }[];
  messages: {
    id: string;
    threadId: string;
    body: string;
    sentAt: string;
    attachments: { name: string; mime: string; sizeBytes: number }[];
    revisions: { body: string; editedAt: string }[];
    reactions: string[];
  }[];
  /** A bound was reached: the oldest rows were left out. */
  truncated: boolean;
}

export const accountExportInternal = api(
  { expose: false, method: "POST", path: "/internal/messaging/account-export" },
  async (req: {
    tenantId: string;
    userId: string;
    exportId: string;
  }): Promise<AccountMessagesExportWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("user", req.userId);
      const a = {
        ...authAs({ tenantID: req.tenantId, userID: req.userId, name: "Account data export" }),
        tenantID: req.tenantId,
      };
      const out = await withTenant(await getOrm(), a, async (em) => {
        const members = await em.find(
          MemberRow,
          { userId: req.userId as never },
          { limit: EXPORT_LIMITS.threads + 1 },
        );
        const threadIds = members.slice(0, EXPORT_LIMITS.threads).map((m) => m.threadId as string);
        const threads = threadIds.length
          ? await em.find(ThreadRow, { id: { $in: threadIds as never[] } })
          : [];
        const byThread = new Map(threads.map((t) => [t.id as string, t]));
        // Own messages only, newest first, in threads the member is still in.
        const messages = threadIds.length
          ? await em.find(
              MessageRow,
              { senderUserId: req.userId as never, threadId: { $in: threadIds as never[] } },
              { orderBy: { sentAt: "desc" }, limit: EXPORT_LIMITS.messages + 1 },
            )
          : [];
        const kept = messages.slice(0, EXPORT_LIMITS.messages);
        const ids = kept.map((m) => m.id as string);
        const edits = ids.length
          ? await em.find(
              EditRow,
              { messageId: { $in: ids as never[] } },
              { orderBy: { editedAt: "asc" } },
            )
          : [];
        const reactions = ids.length
          ? await em.find(ReactionRow, {
              messageId: { $in: ids as never[] },
              userId: req.userId as never,
            })
          : [];
        const revisionsOf = new Map<string, { body: string; editedAt: string }[]>();
        for (const e of edits)
          revisionsOf.set(e.messageId as string, [
            ...(revisionsOf.get(e.messageId as string) ?? []),
            { body: e.body, editedAt: e.editedAt.toISOString() },
          ]);
        return {
          threads: members.slice(0, EXPORT_LIMITS.threads).flatMap((m) => {
            const t = byThread.get(m.threadId as string);
            return t
              ? [
                  {
                    id: t.id as string,
                    kind: t.kind,
                    subject: t.subject,
                    joinedAs: m.kind,
                    createdAt: t.createdAt.toISOString(),
                    lastMessageAt: t.lastMessageAt.toISOString(),
                    lastReadAt: m.lastReadAt?.toISOString() ?? null,
                    archivedAt: m.archivedAt?.toISOString() ?? null,
                  },
                ]
              : [];
          }),
          messages: kept.map((m) => ({
            id: m.id as string,
            threadId: m.threadId as string,
            body: m.body,
            sentAt: m.sentAt.toISOString(),
            attachments: m.attachments.map((x) => ({
              name: x.name,
              mime: x.mime,
              sizeBytes: x.sizeBytes,
            })),
            revisions: revisionsOf.get(m.id as string) ?? [],
            reactions: reactions.filter((r) => r.messageId === m.id).map((r) => r.emoji),
          })),
          truncated:
            members.length > EXPORT_LIMITS.threads || messages.length > EXPORT_LIMITS.messages,
        };
      });
      if (out.threads.length)
        await recordAudit(a, req.tenantId, {
          action: "record.exported",
          scopePath: "",
          target: { type: "message_thread", id: req.userId, label: "Own messages" },
          reason: "Account data export requested by the member",
          idempotencyKey: `account-export:${req.exportId}:messaging`,
          dedupeKey: `account-export:${req.exportId}:messaging`,
        });
      return out;
    }),
);
