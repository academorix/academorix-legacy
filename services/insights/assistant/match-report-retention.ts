import { toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { MatchReportRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Match report retention (DPIA C7; plan ai-full-scope §16). `match_report_drafts.body` is a copy
 * of the AI text and may name a child by first name, so it follows the AI draft periods:
 *
 *   draft / discarded   deleted 90 days after it was made (like its `ai_drafts` copy), approved
 *                       or not — a coach approves within days of the match
 *   approved            the report families read: deleted 365 days after it was approved (one
 *                       season, then gone; DRAFT period, owner to confirm in the DPIA addendum)
 *
 * The academy's erasure removes every row sooner; a member's erasure removes the drafts they made
 * (member-erasure.ts). Daily, every academy that has assistant data (`known_tenants`).
 */

export const MATCH_REPORT_DRAFT_DAYS = 90;
export const MATCH_REPORT_APPROVED_DAYS = 365;
const DAY = 86_400_000;

/** Internal: delete expired match reports in every tenant (`at` moves "now", for the test). */
export const purgeOldMatchReports = api(
  { expose: false, method: "POST", path: "/internal/assistant/match-reports/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; reports: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const draftCutoff = new Date(now.getTime() - MATCH_REPORT_DRAFT_DAYS * DAY);
    const approvedCutoff = new Date(now.getTime() - MATCH_REPORT_APPROVED_DAYS * DAY);
    const orm = await getOrm();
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
            approvedAt: { $lt: approvedCutoff },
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
