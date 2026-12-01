import type { AnnouncementReadFact, DeliveryFact } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { academyRootOf, can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { AnnouncementRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { gate } from "./gate";

/*
 * Engagement data owned by notifications (row 2.20, ANALYTICS.md section 8):
 *
 *  - Announcement read receipts (`announcement_reads`, migration 13): written when a recipient
 *    opens an announcement (`POST /notifications/announcements/:announcementId/read`) or reads its
 *    inbox item (`recordAnnouncementReads`, called by markNotifications). Only a member the
 *    announcement was sent to leaves one, so the read rate can't exceed 100%.
 *  - `engagementForReports` (internal): announcement recipient / reader counts and delivery
 *    outcomes grouped by channel, status and UTC day — counts only, no title, body, name or id.
 */

/** Marks one announcement read by the caller (first read wins; repeats change nothing). */
export const markAnnouncementRead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/notifications/announcements/:announcementId/read",
  },
  async ({ announcementId }: { announcementId: string }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      fromPublicId("announcement", announcementId);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ann = await em.findOne(AnnouncementRow, {
          id: announcementId as never,
          // A recipient can open it while it is still fanning out (ACA-2120).
          status: { $in: ["sending", "sent", "sent_with_failures"] },
          sendAt: { $lte: new Date() },
        });
        const me = fromPublicId("user", a.userID);
        const recipient = !!ann?.recipientIds.some((id) => String(id) === me);
        // Staff who may send academy-wide see every announcement; the rest only the ones they
        // received. An announcement's audience names nodes by id, so "every" is the academy
        // root's: a branch sender never learns of another branch's (ACA-2649).
        if (!ann || (!recipient && !can(a, "announcements.send", academyRootOf(a))))
          throw coded.notFound("notifications_announcement_not_found", "announcement not found");
        if (!recipient) return { recorded: false };
        await recordAnnouncementReads(em, a.tenantID, a.userID, [announcementId], new Date());
        return { recorded: true };
      });
    }),
);

/**
 * Records `userId`'s first read of each announcement in `announcementIds` they were sent
 * (others are skipped silently). Public ids in, one statement, repeats ignored.
 */
export async function recordAnnouncementReads(
  em: EntityManager,
  tenantId: string,
  userId: string,
  announcementIds: readonly string[],
  at: Date,
): Promise<void> {
  const ids = [...new Set(announcementIds)].map((id) => fromPublicId("announcement", id));
  if (ids.length === 0) return;
  const user = fromPublicId("user", userId);
  await em.execute(
    `INSERT INTO announcement_reads (announcement_id, user_id, tenant_id, read_at)
     SELECT a.id, ?::uuid, a.tenant_id, ?::timestamptz
       FROM announcements a
      WHERE a.tenant_id = ?::uuid AND a.status IN ('sending', 'sent', 'sent_with_failures')
        AND a.id = ANY(?::uuid[]) AND ?::uuid = ANY(a.recipient_ids)
     ON CONFLICT DO NOTHING`,
    [user, at, fromPublicId("tenant", tenantId), `{${ids.join(",")}}`, user],
  );
}

const MAX_DAYS = 90;

interface DeliveryGroupOut {
  channel: string;
  status: string;
  day: Date | string;
  n: number;
}

interface AnnouncementOut {
  send_at: Date | string;
  recipients: number;
  readers: number;
}

export interface NotificationsEngagementWire {
  /** Deliveries by channel, status and day (the in-app inbox is not a provider channel). */
  deliveries: DeliveryFact[];
  /** Sent announcements with their recipient and reader counts. */
  announcements: AnnouncementReadFact[];
}

export const engagementForReports = api(
  { expose: false, method: "POST", path: "/internal/notifications/reports/engagement" },
  async (req: { tenantId: string; since: string }): Promise<NotificationsEngagementWire> =>
    guard(async () => {
      const tenant = fromPublicId("tenant", req.tenantId);
      const sinceMs = Date.parse(req.since);
      if (Number.isNaN(sinceMs))
        throw coded.invalidArgument(
          "notifications_since_must_be_iso_timestamp",
          "since must be an ISO timestamp",
        );
      const since = new Date(Math.max(sinceMs, Date.now() - MAX_DAYS * 86_400_000));
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const groups = await em.execute<DeliveryGroupOut[]>(
          `SELECT channel, status, date_trunc('day', created_at) AS day, count(*)::int AS n
             FROM deliveries
            WHERE tenant_id = ?::uuid AND created_at >= ?::timestamptz AND channel <> 'in_app'
            GROUP BY channel, status, date_trunc('day', created_at)`,
          [tenant, since],
        );
        const anns = await em.execute<AnnouncementOut[]>(
          `SELECT a.send_at, cardinality(a.recipient_ids)::int AS recipients,
                  (SELECT count(*)::int FROM announcement_reads r
                    WHERE r.announcement_id = a.id AND r.tenant_id = a.tenant_id
                      AND r.user_id = ANY(a.recipient_ids)) AS readers
             FROM announcements a
            WHERE a.tenant_id = ?::uuid AND a.status IN ('sending', 'sent', 'sent_with_failures')
              AND a.send_at >= ?::timestamptz AND a.send_at <= now()`,
          [tenant, since],
        );
        return {
          deliveries: groups.map((g) => ({
            channel: g.channel,
            status: g.status,
            at: new Date(g.day).toISOString(),
            count: g.n,
          })),
          announcements: anns.map((x) => ({
            sentAt: new Date(x.send_at).toISOString(),
            recipients: x.recipients,
            readers: x.readers,
          })),
        };
      });
    }),
);
