import { withGlobal, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { nextReportRun } from "@academorix/domain";

import { buildDigest, withIndex } from "./endpoints";
import { SavedReportRow, ScheduleIndexRow, ScheduleRow } from "../../../database/entities/entities";
import { reportDigestRequested } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Scheduled report digests. Every 15 minutes the cron finds due schedules in the global
 * index, re-checks each recipient's permissions in iam at send time, builds their digest over
 * their own grants and emits `report-digest-requested` (the notification intent the
 * notifications service turns into the `report-digest` e-mail). A recipient who lost access
 * is skipped, and the schedule's `lastOutcome` says so.
 */

export interface DigestRunResult {
  schedules: number;
  queued: number;
  skipped: number;
}

export async function runDigests(now: Date): Promise<DigestRunResult> {
  const orm = await getOrm();
  const due = await withGlobal(orm, (em) =>
    em.find(
      ScheduleIndexRow,
      { nextRunAt: { $lte: now } },
      { orderBy: { nextRunAt: "asc" }, limit: 100 },
    ),
  );
  const out: DigestRunResult = { schedules: 0, queued: 0, skipped: 0 };
  for (const idx of due) {
    const next = await withTenant(orm, { tenantID: idx.tenantId }, async (em) => {
      const s = await em.findOne(ScheduleRow, { id: idx.scheduleId as never });
      const rep = s ? await em.findOne(SavedReportRow, { id: s.savedReportId as never }) : null;
      if (!s || !rep || !s.active) return null;
      let queued = 0;
      let skipped = 0;
      for (const userId of s.recipientUserIds) {
        try {
          const d = await buildDigest(em, idx.tenantId, s, rep, userId, now);
          await reportDigestRequested.publish({
            version: 1,
            dedupeKey: `digest:${s.id}:${userId}:${(s.nextRunAt ?? now).toISOString()}`,
            tenantId: idx.tenantId,
            scheduleId: s.id,
            recipient: { userId, name: d.recipient.name, email: d.recipient.email },
            reportTitle: d.reportTitle,
            scopeLabel: d.scopeLabel,
            periodLabel: d.periodLabel,
            highlights: d.highlights.map((h) => ({
              label: h.label,
              value: h.value,
              tone: h.tone ?? null,
            })),
            preview: d.preview,
            totalRows: d.totalRows,
            reportUrl: d.reportUrl,
            csv: d.csv,
            occurredAt: now.toISOString(),
          });
          queued++;
        } catch (e) {
          if (e instanceof APIError && e.code === "failed_precondition") skipped++;
          else throw e;
        }
      }
      s.lastRunAt = now;
      s.lastOutcome =
        `Queued ${queued} digest${queued === 1 ? "" : "s"} — waiting on the email provider (Resend)` +
        (skipped
          ? `; ${skipped} recipient${skipped === 1 ? "" : "s"} can no longer open the report`
          : "");
      s.nextRunAt = nextReportRun(s as never, now);
      await em.flush();
      out.schedules++;
      out.queued += queued;
      out.skipped += skipped;
      return s.nextRunAt;
    });
    await withIndex(orm, idx.scheduleId, idx.tenantId, next);
  }
  return out;
}

/** Internal: run the digests due at `at` (tests, and a manual catch-up after an outage). */
export const runDueDigestsAt = api(
  { expose: false, method: "POST", path: "/internal/reports/digests/run" },
  async (req: { at: string }): Promise<DigestRunResult> => runDigests(new Date(req.at)),
);

export const runDueDigests = api(
  { expose: false, method: "POST", path: "/internal/reports/digests/cron" },
  async (): Promise<DigestRunResult> => runDigests(new Date()),
);

export const _digests = new CronJob("reports-digests", {
  title: "Send scheduled report digests",
  every: "15m",
  endpoint: runDueDigests,
});
