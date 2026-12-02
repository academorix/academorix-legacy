import { forecastCreditBurn } from "@academorix/domain";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { me, read, staff } from "../../commerce/services/shared.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.43 — credit burn forecast for finance (row 15.54). Tenant-wide counts from the unit
 * ledger: net units consumed per week from credit lots (packs, make-ups, carryover, trials,
 * adjustments — allowance lots reset every cycle by design and are left out), the units still
 * available, and when they expire. The rule (`forecastCreditBurn`) projects the pace and the
 * breakage. Counts only: no athlete, payer or lot id leaves this endpoint.
 */

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
/** Weeks of consumption history read. */
export const CREDIT_FORECAST_WEEKS = 12;

export interface CreditForecastWire {
  /** Credit units available now. */
  available: number;
  /** Expected units consumed next week. */
  weeklyBurn: number;
  /** Weeks until the available units run out at that pace; null when nothing is being used. */
  weeksOfCover: number | null;
  /** Units expected to expire unused (earliest-expiring lots are used first). */
  expectedExpiredUnits: number;
  /** Weeks of history the forecast stands on. */
  basedOn: number;
  /** Net units consumed per week, oldest first (each a rolling 7 days; the last is the 7 days to now). */
  weeklyConsumed: number[];
}

/** Week buckets (`ago` 0 = the last 7 days) → a dense series, oldest first. */
export function weeklySeries(rows: readonly { ago: number; units: number }[], weeks: number) {
  const out = Array.from({ length: weeks }, () => 0);
  for (const r of rows) {
    const i = weeks - 1 - r.ago;
    if (r.ago >= 0 && r.ago < weeks) out[i] = (out[i] ?? 0) + r.units;
  }
  return out;
}

/** `GET /commerce/admin/credit-forecast` — entitlements.view. */
export const creditForecast = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/credit-forecast",
  },
  async (): Promise<CreditForecastWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "entitlements.view");
      return read(a, async (em) => {
        const consumed = await em.execute<{ ago: number; units: number }[]>(
          `SELECT floor(extract(epoch FROM (now() - t.at)) / 604800)::int AS ago,
                  SUM(e.units)::int AS units
             FROM entitlement_txns t
             JOIN entitlement_entries e ON e.txn_id = t.id AND e.tenant_id = t.tenant_id
             JOIN entitlement_grants g ON g.id = e.grant_id AND g.tenant_id = t.tenant_id
            WHERE t.tenant_id = ${TENANT} AND e.bucket = 'consumed' AND g.source <> 'allowance'
              AND t.at > now() - make_interval(weeks => ?)
            GROUP BY 1`,
          [CREDIT_FORECAST_WEEKS],
        );
        const lots = await em.execute<{ units: number; in_weeks: number | null }[]>(
          `SELECT SUM(e.units)::int AS units,
                  CASE WHEN g.expires_on IS NULL THEN NULL
                       ELSE floor((g.expires_on - current_date) / 7.0)::int END AS in_weeks
             FROM entitlement_grants g
             JOIN entitlement_entries e ON e.grant_id = g.id AND e.tenant_id = g.tenant_id
            WHERE g.tenant_id = ${TENANT} AND e.bucket = 'available' AND g.source <> 'allowance'
              AND g.valid_from <= current_date
              AND (g.expires_on IS NULL OR g.expires_on >= current_date)
            GROUP BY g.id
           HAVING SUM(e.units) > 0`,
        );
        const weeklyConsumed = weeklySeries(
          consumed.map((r) => ({ ago: Number(r.ago), units: Number(r.units) })),
          CREDIT_FORECAST_WEEKS,
        );
        const available = lots.reduce((s, l) => s + Number(l.units), 0);
        const expiring = lots
          .filter((l) => l.in_weeks !== null)
          .map((l) => ({ units: Number(l.units), inWeeks: Number(l.in_weeks) }));
        return {
          available,
          weeklyConsumed,
          ...forecastCreditBurn({ available, weeklyConsumed, expiring }),
        };
      });
    }),
);
