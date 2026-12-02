import { toPublicId, withTenant } from "@academorix/db";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { channelTranscriptCutoff } from "../../ai_consent/functions/consent-channels-rule";
import { AssistantMessageRow, AssistantThreadRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { transcriptCutoff } from "../../ai_consent/functions/policy/rules";
import { policyTranscriptDaysFor } from "../../ai_consent/functions/policy/store";
import { retentionWindowDays } from "../services/retention-window.service";
import { refreshQuestionTitle } from "../../threads/actions/threads.action";

/*
 * Saved conversations (`assistant_threads` / `assistant_messages`, threads.ts) are kept 90 days:
 * a thread is deleted with its messages 90 days after its last message, and every message is
 * deleted 90 days after it was written, even in a thread still in use — the same window as saved
 * prompts (retention.ts) and AI drafts (drafts.ts). A title drawn from a purged question (not
 * one the owner typed) is replaced by the oldest question left, or the neutral title. Free text
 * can name a child; nothing needs it longer.
 *
 * A channel transcript (a thread with a `channel`: the conversation on WhatsApp, Telegram, email or
 * Apple, ACA-2755) is kept 90 days at most: `channelTranscriptCutoff` caps it there whatever the
 * working-copy window says. That window is itself capped at 90 days (`RETENTION_WINDOWS`
 * `retention.ai.workingCopyDays`, 7 to 90), so no conversation is kept longer (ACA-2752 gap G4).
 */
export const THREAD_RETENTION_DAYS = RETENTION_WINDOWS["retention.ai.workingCopyDays"].default;

/**
 * Internal: in every tenant, delete threads whose last message is older than 90 days, and
 * messages older than 90 days in the threads that stay.
 */
export const purgeOldThreads = api(
  { expose: false, method: "POST", path: "/internal/assistant/threads/purge" },
  async (req: {
    at?: string;
  }): Promise<{ tenants: number; threads: number; messages: number; transcripts: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const days = await retentionWindowDays("retention.ai.workingCopyDays");
    const cutoff = new Date(now.getTime() - days * 86_400_000);
    const channelCutoff = channelTranscriptCutoff(now, days);
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, threads: 0, messages: 0, transcripts: 0 };
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        // ACA-2744: the academy's AI policy may keep transcripts for less (7 to 90 days), never
        // more. Unreadable: the platform window.
        const policyDays = await policyTranscriptDaysFor(tenantID).catch(() => null);
        const until = transcriptCutoff(cutoff, now, policyDays);
        const n = await withTenant(orm, { tenantID }, async (em) => {
          // Channel transcripts first: whole conversations past 90 days, then older messages.
          let transcripts = 0;
          const oldChannel = await em.find(
            AssistantThreadRow,
            { channel: { $ne: null }, lastMessageAt: { $lt: channelCutoff } },
            { fields: ["id"] },
          );
          if (oldChannel.length) {
            const ids = oldChannel.map((x) => x.id);
            await em.nativeDelete(AssistantMessageRow, { threadId: { $in: ids } });
            transcripts = await em.nativeDelete(AssistantThreadRow, { id: { $in: ids } });
          }
          const channelThreads = await em.find(
            AssistantThreadRow,
            { channel: { $ne: null } },
            { fields: ["id"] },
          );
          const channelMessages = channelThreads.length
            ? await em.nativeDelete(AssistantMessageRow, {
                threadId: { $in: channelThreads.map((x) => x.id) },
                createdAt: { $lt: channelCutoff },
              })
            : 0;
          if (channelMessages) {
            const stale = await em.find(AssistantThreadRow, {
              channel: { $ne: null },
              createdAt: { $lt: channelCutoff },
              titleSource: { $in: ["question", "model"] },
            });
            for (const s of stale) await refreshQuestionTitle(em, s);
            await em.flush();
          }
          let threads = 0;
          const old = await em.find(
            AssistantThreadRow,
            { lastMessageAt: { $lt: until } },
            { fields: ["id"] },
          );
          if (old.length) {
            const ids = old.map((t) => t.id);
            await em.nativeDelete(AssistantMessageRow, { threadId: { $in: ids } });
            threads = await em.nativeDelete(AssistantThreadRow, { id: { $in: ids } });
          }
          // Each message 90 days after it was written, whatever its thread's last message.
          const messages = await em.nativeDelete(AssistantMessageRow, {
            createdAt: { $lt: until },
          });
          if (messages) {
            const stale = await em.find(AssistantThreadRow, {
              createdAt: { $lt: until },
              titleSource: { $in: ["question", "model"] },
            });
            for (const t of stale) await refreshQuestionTitle(em, t);
            await em.flush();
          }
          return { threads, messages, transcripts };
        });
        out.threads += n.threads;
        out.messages += n.messages;
        out.transcripts += n.transcripts;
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
  async (): Promise<{
    tenants: number;
    threads: number;
    messages: number;
    transcripts: number;
  }> => purgeOldThreads({}),
);
