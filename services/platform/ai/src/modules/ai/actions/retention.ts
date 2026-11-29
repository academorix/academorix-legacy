import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError } from "encore.dev/log";
import { settings } from "~encore/clients";
import { randomUUID } from "node:crypto";

import {
  AiUsageMonthlyRow,
  AiUsageRow,
  AiVideoUsageRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { foldUsage, totalKey, usageCutoff } from "../functions/usage-fold";

/*
 * AI usage retention (DPIA C7). Per-call detail (`ai_usage`: who called, which capability, token
 * counts) is kept for the academy's `retention.ai.usageMonths` (default 13, never fewer), then
 * folded into `ai_usage_monthly` totals (no user id) and deleted. The totals stay for billing.
 * Video Analytics usage rows (`ai_video_usage`, migration 7: who started a job, its videos) follow
 * the same period and are deleted past it (a month long gone needs no per-job detail).
 */

const SETTING = "retention.ai.usageMonths";
const BATCH = 2000;
const DEFAULT_MONTHS = 13;

/** Fold and delete one academy's detail older than the cutoff; returns rows folded. */
async function foldTenant(tenantID: string, cutoff: Date): Promise<number> {
  let folded = 0;
  for (;;) {
    const n = await withTenant(await getOrm(), { tenantID }, async (em) => {
      const rows = await em.find(
        AiUsageRow,
        { createdAt: { $lt: cutoff } },
        { limit: BATCH, orderBy: { createdAt: "asc" } },
      );
      if (!rows.length) return 0;
      const totals = foldUsage(rows);
      const existing = await em.find(AiUsageMonthlyRow, {
        month: { $in: [...new Set(totals.map((t) => t.month))] },
      });
      const byKey = new Map(existing.map((r) => [totalKey(r), r]));
      for (const t of totals) {
        const row = byKey.get(totalKey(t));
        if (row) {
          row.calls += t.calls;
          row.inputTokens += t.inputTokens;
          row.outputTokens += t.outputTokens;
          row.credits += t.credits;
          row.costMicros += t.costMicros;
        } else em.create(AiUsageMonthlyRow, { id: randomUUID(), tenantId: tenantID, ...t });
      }
      await em.nativeDelete(AiUsageRow, { id: { $in: rows.map((r) => r.id) } });
      await em.flush();
      return rows.length;
    });
    folded += n;
    if (n < BATCH) return folded;
  }
}

/** Delete one academy's Video Analytics job rows older than the cutoff; returns rows deleted. */
export async function purgeVideoUsage(tenantID: string, cutoff: Date): Promise<number> {
  return withTenant(await getOrm(), { tenantID }, (em) =>
    em.nativeDelete(AiVideoUsageRow, { createdAt: { $lt: cutoff } }),
  );
}

/** Internal: fold usage detail past each academy's retention period into monthly totals. */
export const foldOldUsage = api(
  { expose: false, method: "POST", path: "/internal/ai/usage/fold" },
  async (req: { at?: string }): Promise<{ tenants: number; folded: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const orm = await getOrm();
    const ids = (
      await orm.em
        .fork()
        .getConnection()
        .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants")
    ).map((r) => toPublicId("tenant", r.tenant_id));
    const out = { tenants: 0, folded: 0 };
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      // If the academies' periods can't be read, keep their detail and try again tomorrow:
      // folding at the default could delete detail an academy chose to keep longer.
      let values: { tenants: { tenantId: string; values: Record<string, unknown> }[] };
      try {
        values = await settings.tenantValues({ tenantIds: batch, keys: [SETTING] });
      } catch (e) {
        logError("AI usage retention could not read the retention setting", {
          tenants: batch.length,
          error: e instanceof Error ? e.message : "unknown",
        });
        continue;
      }
      const months = new Map(values.tenants.map((t) => [t.tenantId, Number(t.values[SETTING])]));
      for (const tenantID of batch) {
        const m = months.get(tenantID);
        const cutoff = usageCutoff(now, Number.isFinite(m) ? m! : DEFAULT_MONTHS);
        try {
          out.folded += await foldTenant(tenantID, cutoff);
          await purgeVideoUsage(tenantID, cutoff);
          out.tenants++;
        } catch (e) {
          logError("AI usage retention failed for a tenant", {
            tenant: tenantID,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const foldOldUsageDaily = api(
  { expose: false, method: "POST", path: "/internal/ai/usage/fold-daily" },
  async (): Promise<{ tenants: number; folded: number }> => foldOldUsage({}),
);

export const _usageRetention = new CronJob("ai-usage-retention", {
  title: "Fold AI usage detail past the retention period into monthly totals",
  schedule: "55 3 * * *",
  endpoint: foldOldUsageDaily,
});
