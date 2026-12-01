import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { guard } from "../../../../../../platform/service-kit/errors";
import { recordSystemAudit } from "./audit-publish.function";
import { HandoverRow } from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";

/*
 * ACA-1507: a shift handover is kept 90 days (`expires_at`), then deleted. Daily: the academies
 * with handovers past their date come from `workforce_handover_tenants_due` (migration 7, tenant
 * ids only), and each academy's rows are deleted inside its own RLS context. One
 * `workforce_handover.purged` audit event per academy with the count only. A failed academy is
 * logged and left for the next run; the rest carry on. Idempotent: a second run deletes nothing.
 * Reads already refuse a handover past its date, so a late purge never shows one.
 */

export async function purgeHandovers(now: Date = new Date()): Promise<{ deleted: number }> {
  const orm = await getOrm();
  const due = await withGlobal(orm, (em) =>
    em.execute<{ workforce_handover_tenants_due: string }[]>(
      `SELECT workforce_handover_tenants_due(?::timestamptz)`,
      [now.toISOString()],
    ),
  );
  let deleted = 0;
  for (const d of due) {
    const tenantID = toPublicId("tenant", d.workforce_handover_tenants_due);
    try {
      const n = await withTenant(orm, { tenantID }, (em) =>
        em.nativeDelete(HandoverRow, { expiresAt: { $lte: now } }),
      );
      if (n === 0) continue;
      await recordSystemAudit(tenantID, "Handover retention", {
        action: "workforce_handover.purged",
        scopePath: "",
        target: { type: "workforce_handover", id: tenantID, label: "handovers" },
        changes: [{ field: "deleted", after: n, class: "internal" }],
        dedupeKey: `workforce-handover-retention:${tenantID}:${now.toISOString().slice(0, 10)}`,
      });
      deleted += n;
    } catch (e) {
      warn("workforce handover retention failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  return { deleted };
}

/** Internal (the cron): delete every handover past its 90 days. */
export const handoverRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/workforce/handover-retention" },
  async (): Promise<{ deleted: number }> => guard(() => purgeHandovers()),
);

export const _handoverRetention = new CronJob("workforce-handover-retention", {
  title: "Shift handovers: delete 90 days after they were written",
  schedule: "35 3 * * *",
  endpoint: handoverRetentionDaily,
});
