import { RECEPTION_NOTICE_DAYS } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../service-kit/errors";
import { AnnouncementRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * L-C1 (ACA-1452): the candidates for the reception screen's notices. Internal (expose: false, no
 * auth): front-desk names the academy after its own checks (the desk role, the module and the
 * `frontDesk.receptionScreen` flag), then keeps only what `receptionNotices` allows (pinned, sent,
 * to families or members, the whole academy or a scope at or above the desk's branch, at most
 * five). Only the announcement's own words and its audience's ids: never a recipient, an author or
 * a delivery figure. At most 50 pinned rows from the last 30 days.
 */

export interface ReceptionNoticeRowWire {
  id: string;
  title: string;
  body: string;
  translations: Record<string, { title: string; body: string }>;
  pinned: boolean;
  status: string;
  sendAt: string;
  teamIds: string[];
  personas: string[];
  scopeIds: string[];
}

export const receptionNoticeRows = api(
  { expose: false, method: "POST", path: "/internal/notifications/reception-notices" },
  async (req: { tenantId: string }): Promise<{ rows: ReceptionNoticeRowWire[] }> =>
    guard(async () => {
      const now = new Date();
      const since = new Date(now.getTime() - RECEPTION_NOTICE_DAYS * 86_400_000);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(
          AnnouncementRow,
          {
            pinned: true,
            status: { $in: ["sending", "sent", "sent_with_failures"] },
            sendAt: { $gte: since, $lte: now },
          },
          { orderBy: { sendAt: "desc" }, limit: 50 },
        );
        return {
          rows: rows.map((r) => ({
            id: String(r.id),
            title: r.title,
            body: r.body,
            translations: r.translations ?? {},
            pinned: r.pinned,
            status: r.status,
            sendAt: r.sendAt.toISOString(),
            teamIds: [...r.audience.teamIds],
            personas: [...r.audience.personas],
            scopeIds: [...r.audience.scopeIds],
          })),
        };
      });
    }),
);
