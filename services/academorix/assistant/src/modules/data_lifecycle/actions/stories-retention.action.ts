import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { StoryDraftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { retentionWindowDays } from "../services/retention-window.service";

/*
 * Story drafts (tagged ids, captions that may name a consented child, the card's first names) are
 * kept 90 days after they were made, decided or not: the posted story lives in community (24 hours,
 * or the season's highlights), so nothing here needs them longer.
 */

/** Internal: delete story drafts older than 90 days in every tenant. */
export const purgeOldStoryDrafts = api(
  { expose: false, method: "POST", path: "/internal/assistant/stories/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; drafts: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(
      now.getTime() - (await retentionWindowDays("retention.stories.days")) * 86_400_000,
    );
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, drafts: 0 };
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        out.drafts += await withTenant(orm, { tenantID }, (em) =>
          em.nativeDelete(StoryDraftRow, { createdAt: { $lt: cutoff } }),
        );
        out.tenants++;
      } catch (e) {
        logError("story draft retention failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const purgeOldStoryDraftsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/stories/purge-daily" },
  async (): Promise<{ tenants: number; drafts: number }> => purgeOldStoryDrafts({}),
);
