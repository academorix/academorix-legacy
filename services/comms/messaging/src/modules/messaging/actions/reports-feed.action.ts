// Academorix file contract:
// Purpose: Declares the internal endpoint that gives reports median response-time figures from first-read marks, seconds only, never a body.
// Boundary: what reports-feed.action declares and nothing the rest of the messaging module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { responseEpisodes, type MessageReadFact, type ResponseEpisode } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../../orm";

/*
 * Internal read for the reports service (row 2.20, ANALYTICS.md `comm.response_time` and
 * `comm.message_read_time`): timestamps only. No body, subject, name or thread id leaves this
 * service — just "a family message was asked at T and answered at U" and "a staff message sent
 * at T was first read by a family member at U". Same trust as the digest reads: the caller is
 * another service, which checks the viewer's permission before it asks; the tenant is the one
 * the reports service resolved from the session. Limited to the last 90 days and 50 000 rows.
 */

const MAX_ROWS = 50_000;
const MAX_DAYS = 90;

interface MessageRowOut {
  thread_id: string;
  sender_kind: string;
  sent_at: Date | string;
}

interface ReadRowOut {
  sent_at: Date | string;
  read_at: Date | string;
}

const iso = (d: Date | string) => new Date(d).toISOString();

export interface MessagingEngagementWire {
  /** Family messages that opened an episode, with the first staff reply (null = still waiting). */
  episodes: ResponseEpisode[];
  /** Staff messages with the first time a family member read them. */
  reads: MessageReadFact[];
}

export const engagementForReports = api(
  { expose: false, method: "POST", path: "/internal/messaging/reports/engagement" },
  async (req: { tenantId: string; since: string }): Promise<MessagingEngagementWire> =>
    guard(async () => {
      const tenant = fromPublicId("tenant", req.tenantId);
      const sinceMs = Date.parse(req.since);
      if (Number.isNaN(sinceMs))
        throw coded.invalidArgument(
          "messaging_since_must_be_iso_timestamp",
          "since must be an ISO timestamp",
        );
      const since = new Date(Math.max(sinceMs, Date.now() - MAX_DAYS * 86_400_000));
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const messages = await em.execute<MessageRowOut[]>(
          `SELECT m.thread_id::text AS thread_id, m.sender_kind, m.sent_at
             FROM messages m
             JOIN threads t ON t.id = m.thread_id AND t.tenant_id = m.tenant_id
            WHERE m.tenant_id = ?::uuid AND t.kind = 'direct' AND m.sent_at >= ?::timestamptz
            ORDER BY m.sent_at
            LIMIT ${MAX_ROWS}`,
          [tenant, since],
        );
        const reads = await em.execute<ReadRowOut[]>(
          `SELECT m.sent_at, min(r.read_at) AS read_at
             FROM message_reads r
             JOIN messages m ON m.id = r.message_id AND m.tenant_id = r.tenant_id
             JOIN thread_members tm ON tm.thread_id = m.thread_id AND tm.user_id = r.user_id
            WHERE r.tenant_id = ?::uuid AND m.sender_kind = 'staff'
              AND tm.kind IN ('guardian', 'athlete') AND m.sent_at >= ?::timestamptz
            GROUP BY m.id, m.sent_at
            LIMIT ${MAX_ROWS}`,
          [tenant, since],
        );
        return {
          episodes: responseEpisodes(
            messages.map((m) => ({
              threadId: m.thread_id,
              senderKind: m.sender_kind,
              sentAt: iso(m.sent_at),
            })),
          ),
          reads: reads.map((r) => ({ sentAt: iso(r.sent_at), readAt: iso(r.read_at) })),
        };
      });
    }),
);
