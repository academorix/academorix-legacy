import { toPublicId, withTenant } from "@academorix/db";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { AssistantRequestRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { retentionWindowDays } from "../services/retention-window.service";

/*
 * Saved chat prompts (`assistant_requests`, the prompt text a person typed) are kept 90 days,
 * then deleted (DPIA C7), the same window as AI drafts (drafts.ts). Free text can name a child
 * or carry a detail nobody meant to keep; nothing needs it longer.
 */
export const PROMPT_RETENTION_DAYS = RETENTION_WINDOWS["retention.ai.workingCopyDays"].default;

/** Internal: delete saved prompts older than 90 days in every tenant. */
export const purgeOldPrompts = api(
  { expose: false, method: "POST", path: "/internal/assistant/prompts/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; prompts: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(
      now.getTime() - (await retentionWindowDays("retention.ai.workingCopyDays")) * 86_400_000,
    );
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, prompts: 0 };
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        out.prompts += await withTenant(orm, { tenantID }, (em) =>
          em.nativeDelete(AssistantRequestRow, { createdAt: { $lt: cutoff } }),
        );
        out.tenants++;
      } catch (e) {
        logError("saved prompt retention failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const purgeOldPromptsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/prompts/purge-daily" },
  async (): Promise<{ tenants: number; prompts: number }> => purgeOldPrompts({}),
);
