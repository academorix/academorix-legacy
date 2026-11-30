import { toPublicId, withTenant } from "@academorix/db";
import { recordRetainUntil } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { people } from "~encore/clients";

import { MatchReportRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Match report retention (DPIA C7; plan ai-full-scope §16). `match_report_drafts.body` is a copy
 * of the AI text and may name a child by first name, so it follows the AI draft periods:
 *
 *   draft / discarded   deleted 90 days after it was made (like its `ai_drafts` copy), approved
 *                       or not — a coach approves within days of the match
 *   approved            the report families read: kept like messages (owner decision 2026-11-15),
 *                       7 years from its approval when it concerns an under-18, 2 years otherwise.
 *                       The period is fixed when the report is approved (`retain_until`, set by
 *                       `decide` in match-reports.ts from `recordRetainUntil`); deleted once it passes
 *
 * The academy's erasure removes every row sooner; a member's erasure removes the drafts they made
 * (member-erasure.ts). Daily, every academy that has assistant data (`known_tenants`).
 */

export const MATCH_REPORT_DRAFT_DAYS = 90;
const DAY = 86_400_000;

/**
 * Whether an approved report concerns an under-18, decided on the server from people (the same
 * under-18 rule as the assistant's `isMinorAthlete`): a guardian or athlete report is about its
 * subject child; a coach or owner report is team-wide, so any under-18 in the squad counts. An
 * unknown date of birth counts as under 18 (the longer period). Runs as the caller.
 */
export async function reportConcernsMinor(
  role: string,
  subjectAthleteId: string | null,
  squad: readonly string[],
): Promise<boolean> {
  const ids =
    role === "guardian" || role === "athlete"
      ? subjectAthleteId
        ? [subjectAthleteId]
        : []
      : [...squad];
  // A subject-less family report cannot happen (a table check); fail closed to the longer period.
  if ((role === "guardian" || role === "athlete") && !ids.length) return true;
  if (!ids.length) return false;
  return (await people.anyAthleteUnder18({ athleteIds: ids })).anyUnder18;
}

/** The date an approved report is deleted: 7 years after approval when it concerns an under-18, else 2. */
export const reportRetainUntil = (approvedAt: Date, concernsMinor: boolean): Date =>
  new Date(recordRetainUntil(approvedAt.toISOString(), concernsMinor));

/** Internal: delete expired match reports in every tenant (`at` moves "now", for the test). */
export const purgeOldMatchReports = api(
  { expose: false, method: "POST", path: "/internal/assistant/match-reports/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; reports: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const draftCutoff = new Date(now.getTime() - MATCH_REPORT_DRAFT_DAYS * DAY);
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, reports: 0 };
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        out.reports += await withTenant(orm, { tenantID }, async (em) => {
          const drafts = await em.nativeDelete(MatchReportRow, {
            status: { $in: ["draft", "discarded"] },
            createdAt: { $lt: draftCutoff },
          });
          const approved = await em.nativeDelete(MatchReportRow, {
            status: "approved",
            retainUntil: { $lte: now },
          });
          return drafts + approved;
        });
        out.tenants++;
      } catch (e) {
        logError("match report retention failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const purgeOldMatchReportsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/match-reports/purge-daily" },
  async (): Promise<{ tenants: number; reports: number }> => purgeOldMatchReports({}),
);
