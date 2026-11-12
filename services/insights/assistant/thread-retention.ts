import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { AssistantMessageRow, AssistantThreadRow } from "./entities";
import { getOrm } from "./orm";
import { NEW_CHAT, threadTitle } from "./title";

/*
 * Saved conversations (`assistant_threads` / `assistant_messages`, threads.ts) are kept 90 days:
 * a thread is deleted with its messages 90 days after its last message, and every message is
 * deleted 90 days after it was written, even in a thread still in use — the same window as saved
 * prompts (retention.ts) and AI drafts (drafts.ts). A title drawn from a purged question (not
 * one the owner typed) is replaced by the oldest question left, or the neutral title. Free text
 * can name a child; nothing needs it longer.
 */
export const THREAD_RETENTION_DAYS = 90;

/** The locale a title was written in, by its script (for the neutral title). */
export function titleLocale(title: string): "en" | "ar" | "ru" {
  if (/\p{Script=Arabic}/u.test(title)) return "ar";
  if (/\p{Script=Cyrillic}/u.test(title)) return "ru";
  return "en";
}

/**
 * Internal: in every tenant, delete threads whose last message is older than 90 days, and
 * messages older than 90 days in the threads that stay.
 */
export const purgeOldThreads = api(
  { expose: false, method: "POST", path: "/internal/assistant/threads/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; threads: number; messages: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(now.getTime() - THREAD_RETENTION_DAYS * 86_400_000);
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, threads: 0, messages: 0 };
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        const n = await withTenant(orm, { tenantID }, async (em) => {
          let threads = 0;
          const old = await em.find(
            AssistantThreadRow,
            { lastMessageAt: { $lt: cutoff } },
            { fields: ["id"] },
          );
          if (old.length) {
            const ids = old.map((t) => t.id);
            await em.nativeDelete(AssistantMessageRow, { threadId: { $in: ids } });
            threads = await em.nativeDelete(AssistantThreadRow, { id: { $in: ids } });
          }
          // Each message 90 days after it was written, whatever its thread's last message.
          const messages = await em.nativeDelete(AssistantMessageRow, {
            createdAt: { $lt: cutoff },
          });
          if (messages) {
            const stale = await em.find(AssistantThreadRow, {
              createdAt: { $lt: cutoff },
              titleSource: { $in: ["question", "model"] },
            });
            for (const t of stale) {
              const q = await em.findOne(
                AssistantMessageRow,
                {
                  threadId: t.id,
                  role: "user",
                  kind: "message",
                  status: "done",
                  text: { $ne: "" },
                },
                { orderBy: { createdAt: "asc" } },
              );
              const locale = titleLocale(t.title);
              const title = q ? threadTitle(q.text, locale) : NEW_CHAT[locale]!;
              if (title !== t.title || t.titleSource !== "question")
                em.assign(t, { title, titleSource: "question" });
            }
            await em.flush();
          }
          return { threads, messages };
        });
        out.threads += n.threads;
        out.messages += n.messages;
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
  async (): Promise<{ tenants: number; threads: number; messages: number }> => purgeOldThreads({}),
);
