import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { RptSettingsRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Internal (BL 2.12): one academy's headline figures for its organization's home — tenancy
 * stores them in its roll-up read model and sums them across the organization's academies.
 * Computed from this service's own event-fed read models (never another database), for the
 * CALLER's academy only (tenant from AuthData; tenancy binds it per academy). Counts and integer
 * minor units — no names, no payer, no invoice number leaves this endpoint.
 *
 *   activeAthletes     distinct athletes with an enrolment that has not ended
 *   overdueInvoices    open invoices (issued | partially_paid | overdue) with an amount due,
 *                      due before today in the academy's zone — the `arrearsAgeing` rule
 *   overdueMinor       their amount due, in `currency` only (money is never mixed)
 *   collected30dMinor  collections (receivable drops) of the last 30 days, in `currency`
 */

export interface AcademyRollupFiguresWire {
  activeAthletes: number;
  overdueInvoices: number;
  overdueMinor: number;
  collected30dMinor: number;
}

/** Today (YYYY-MM-DD) in a time zone; UTC when the zone is unknown. */
function localDate(now: Date, timeZone: string | null | undefined): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export const academyRollupFigures = api(
  { expose: false, auth: true, method: "POST", path: "/internal/reports/academy-rollup" },
  async (req: { currency: string }): Promise<AcademyRollupFiguresWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "reports_currency_must_be_iso_4217",
          "currency must be ISO 4217",
        );
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const now = new Date();
      return withTenant(await getOrm(), a, async (em) => {
        const settings = await em.findOne(RptSettingsRow, {});
        const today = localDate(now, settings?.timeZone);
        const since = new Date(now.getTime() - 30 * 86_400_000);
        const [athletes] = await em.execute<{ n: number }[]>(
          `SELECT count(DISTINCT athlete_id)::int AS n FROM rpt_enrollments
            WHERE tenant_id = ?::uuid AND ended_on IS NULL`,
          [tenantUuid],
        );
        const [overdue] = await em.execute<{ n: number; minor: string | null }[]>(
          `SELECT count(*)::int AS n, coalesce(sum(amount_due_minor), 0)::bigint AS minor
             FROM rpt_invoices
            WHERE tenant_id = ?::uuid AND currency = ? AND amount_due_minor > 0
              AND status IN ('issued', 'partially_paid', 'overdue') AND due_on < ?`,
          [tenantUuid, req.currency, today],
        );
        const [collected] = await em.execute<{ minor: string | null }[]>(
          `SELECT coalesce(sum(amount_minor), 0)::bigint AS minor FROM rpt_collections
            WHERE tenant_id = ?::uuid AND currency = ? AND at >= ?`,
          [tenantUuid, req.currency, since],
        );
        return {
          activeAthletes: athletes?.n ?? 0,
          overdueInvoices: overdue?.n ?? 0,
          overdueMinor: Number(overdue?.minor ?? 0),
          collected30dMinor: Number(collected?.minor ?? 0),
        };
      });
    }),
);
