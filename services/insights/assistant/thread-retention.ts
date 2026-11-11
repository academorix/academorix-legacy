import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { AssistantMessageRow, AssistantThreadRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Saved conversations (`assistant_threads` / `assistant_messages`, threads.ts) are kept 90 days
 * after the thread's last message, then deleted with their messages — the same window as saved
 * prompts (retention.ts) and AI drafts (drafts.ts). Free text can name a child; nothing needs it
 * longer.
 */
export const THREAD_RETENTION_DAYS = 90;

/** Internal: delete threads whose last message is older than 90 days, in every tenant. */
export const purgeOldThreads = api(
  { expose: false, method: "POST", path: "/internal/assistant/threads/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; threads: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(now.getTime() - THREAD_RETENTION_DAYS * 86_400_000);
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, threads: 0 };
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        out.threads += await withTenant(orm, { tenantID }, async (em) => {
          const old = await em.find(
            AssistantThreadRow,
            { lastMessageAt: { $lt: cutoff } },
            { fields: ["id"] },
          );
          if (!old.length) return 0;
          const ids = old.map((t) => t.id);
          await em.nativeDelete(AssistantMessageRow, { threadId: { $in: ids } });
          return em.nativeDelete(AssistantThreadRow, { id: { $in: ids } });
        });
        out.tenants++;
      } catch (e) {
        logError("assistant thread retention failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const purgeOldThreadsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/threads/purge-daily" },
  async (): Promise<{ tenants: number; threads: number }> => purgeOldThreads({}),
);
