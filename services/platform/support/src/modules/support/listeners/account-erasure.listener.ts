import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { info, error as logError } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { alertOnLastAttempt } from "../../../../../service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { ERASED_AUTHOR_NAME } from "../functions/member-erasure-rules.function";
import { withPrivileged } from "../services/store.service";

/*
 * ACA-3116: support's part of one member's account erasure (`identity.account-erased`). Until
 * now only the member's app requests went (app-requests.ts); their support requests, the thread
 * messages they wrote and the file requests on them stayed, with free text that may hold anything
 * the member typed. There is no retention reason to keep them (AGENTS.md PII: a ticket is kept to
 * answer the member, nothing else), so, in every academy:
 *
 *   the member's own tickets      deleted, with every message and file request on them (the
 *                                 operator's replies too: they answer the erased member)
 *   their messages elsewhere      a message they wrote on someone else's ticket (an owner or admin
 *                                 answering a colleague's request, or an operator's reply) stays,
 *                                 so that member's thread keeps its shape and its file requests
 *                                 their ask, but the name becomes identity's "Deleted user", the
 *                                 body is emptied and the file refs dropped: no text of theirs is
 *                                 left to read
 *   other links                   `assignee_user_id` on a ticket that stays and `sent_by` on a
 *                                 file request that stays are cleared (null)
 *
 * Isolation: support tickets are tenant-owned (RLS ENABLE + FORCE). One privileged read
 * (`withPrivileged`, ids only) finds the academies where the member has support rows, the way the
 * operator ticket lookup does; every write then runs inside that academy's own `withTenant`, and
 * every statement also names the academy and the member. Another member's ticket and another
 * academy's rows are never touched.
 *
 * Idempotent: a redelivery finds nothing and changes nothing. Where something changed, one audit
 * event per academy (`support_member.erased`, ids and counts only) is published inside the
 * academy's transaction with a stable dedupeKey, so a failed publish rolls the deletes back and
 * the redelivery redoes both. Counts only in logs; never a body, a name or a file id.
 *
 * Files: the platform/files slots the deleted rows pointed at (screenshot, message attachments,
 * sent files) are not deleted here (see the ACA-3116 report: platform/files has no
 * account-erased subscriber).
 */

/** What one erasure changed, summed over the academies (counts only). */
export interface SupportMemberErasure {
  /** Academies with at least one support row of the member still to erase. */
  academies: number;
  /** The member's own tickets deleted. */
  tickets: number;
  /** Messages deleted with those tickets. */
  messages: number;
  /** File requests deleted with those tickets. */
  fileRequests: number;
  /** The member's messages on someone else's ticket, name and body cleared. */
  messagesCleared: number;
  /** Tickets that stay, with the member as assignee, cleared. */
  assigneesCleared: number;
  /** File requests that stay, with the member as sender, cleared. */
  sendersCleared: number;
}

const ZERO: SupportMemberErasure = {
  academies: 0,
  tickets: 0,
  messages: 0,
  fileRequests: 0,
  messagesCleared: 0,
  assigneesCleared: 0,
  sendersCleared: 0,
};

/** `WITH d AS (<statement> RETURNING 1) SELECT count(*)`: the rows one statement changed. */
async function counted(em: EntityManager, statement: string, params: unknown[]): Promise<number> {
  const r = await em.execute<{ n: number }[]>(
    `WITH d AS (${statement} RETURNING 1) SELECT count(*)::int AS n FROM d`,
    params,
  );
  return Number(r[0]?.n ?? 0);
}

/**
 * The academies (uuid text) where the member has any support row still to erase: ids only. A message
 * of theirs that an earlier delivery already cleared (the "Deleted user" name, no body, no file refs:
 * the same test as the clearing UPDATE below) keeps its author id but has nothing left to erase, so a
 * redelivery finds no academy and reports zero counts (ACA-4022).
 */
async function academiesOf(u: string): Promise<string[]> {
  const rows = await withPrivileged((em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM (
         SELECT tenant_id FROM support_tickets WHERE user_id = ?::uuid OR assignee_user_id = ?::uuid
         UNION SELECT tenant_id FROM support_ticket_messages
          WHERE author_user_id = ?::uuid
            AND (author_name <> ? OR body <> '' OR cardinality(file_refs) > 0)
         UNION SELECT tenant_id FROM support_file_requests WHERE sent_by = ?::uuid
       ) x`,
      [u, u, u, ERASED_AUTHOR_NAME, u],
    ),
  );
  return rows.map((r) => r.tenant_id);
}

export async function onAccountErasedSupport(msg: AccountErasedV1): Promise<SupportMemberErasure> {
  if (msg.version !== 1) return { ...ZERO };
  const u = fromPublicId("user", msg.userId);
  const total: SupportMemberErasure = { ...ZERO };
  const orm = await getOrm();
  for (const t of await academiesOf(u)) {
    const tenantID = toPublicId("tenant", t);
    try {
      const one = await withTenant(orm, { tenantID }, async (em) => {
        const own = `SELECT id FROM support_tickets WHERE tenant_id = ?::uuid AND user_id = ?::uuid`;
        const fileRequests = await counted(
          em,
          `DELETE FROM support_file_requests
            WHERE tenant_id = ?::uuid AND ticket_id IN (${own})`,
          [t, t, u],
        );
        const messages = await counted(
          em,
          `DELETE FROM support_ticket_messages
            WHERE tenant_id = ?::uuid AND ticket_id IN (${own})`,
          [t, t, u],
        );
        const tickets = await counted(
          em,
          `DELETE FROM support_tickets WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
          [t, u],
        );
        const messagesCleared = await counted(
          em,
          `UPDATE support_ticket_messages SET author_name = ?, body = '', file_refs = '{}'
            WHERE tenant_id = ?::uuid AND author_user_id = ?::uuid
              AND (author_name <> ? OR body <> '' OR cardinality(file_refs) > 0)`,
          [ERASED_AUTHOR_NAME, t, u, ERASED_AUTHOR_NAME],
        );
        const assigneesCleared = await counted(
          em,
          `UPDATE support_tickets SET assignee_user_id = NULL
            WHERE tenant_id = ?::uuid AND assignee_user_id = ?::uuid`,
          [t, u],
        );
        const sendersCleared = await counted(
          em,
          `UPDATE support_file_requests SET sent_by = NULL
            WHERE tenant_id = ?::uuid AND sent_by = ?::uuid`,
          [t, u],
        );
        const counts = {
          tickets,
          messages,
          fileRequests,
          messagesCleared,
          assigneesCleared,
          sendersCleared,
        };
        if (Object.values(counts).some((n) => n > 0))
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "support_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: [
              { field: "ticketsDeleted", after: tickets, class: "internal" },
              { field: "messagesDeleted", after: messages, class: "internal" },
              { field: "fileRequestsDeleted", after: fileRequests, class: "internal" },
              { field: "messagesCleared", after: messagesCleared, class: "internal" },
              { field: "assigneesCleared", after: assigneesCleared, class: "internal" },
              { field: "sendersCleared", after: sendersCleared, class: "internal" },
            ],
            dedupeKey: `support.erased:${tenantID}:${msg.userId}`,
          });
        return counts;
      });
      total.academies += 1;
      total.tickets += one.tickets;
      total.messages += one.messages;
      total.fileRequests += one.fileRequests;
      total.messagesCleared += one.messagesCleared;
      total.assigneesCleared += one.assigneesCleared;
      total.sendersCleared += one.sendersCleared;
    } catch (e) {
      logError("support: member erasure failed for an academy", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  if (total.academies > 0)
    info("support: an erased member's support requests removed", { ...total });
  return total;
}

export const _supportAccountErased = new Subscription(
  accountErased,
  "support-tickets-account-erased",
  {
    handler: async (msg) => {
      await alertOnLastAttempt("support-tickets-account-erased", msg.userId, () =>
        onAccountErasedSupport(msg),
      );
    },
    // ACCOUNT_ERASED_RETRY (service-kit/account-erased-policy.ts): done well inside the 2-day erase margin.
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);
