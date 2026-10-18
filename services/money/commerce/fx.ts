import { convertMinor, crossRate, parseEcbDaily, type EcbDaily } from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { getOrm } from "./orm";

/*
 * Reporting-currency conversion (row 2.48, decision D-2). Every invoice and refund freezes its
 * rate into the academy's reporting currency (commerce settings `currency`) when it is written;
 * nothing is recomputed later. Rates come from ECB's daily reference rates, cached in `fx_rates`
 * (global reference data) by the daily cron below.
 */

export const ECB_DAILY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

export interface ReportingColumns {
  reportingCurrency: string | null;
  fxRateToReporting: number | null;
  reportingAmountMinor: number | null;
  fxRateSource: string | null;
  fxFetchedAt: Date | null;
}

const NONE: ReportingColumns = {
  reportingCurrency: null,
  fxRateToReporting: null,
  reportingAmountMinor: null,
  fxRateSource: null,
  fxFetchedAt: null,
};

/**
 * The conversion of `amountMinor` (in `currency`) into `reporting`, frozen now: same currency →
 * rate 1; otherwise the latest ECB day on or before `at`. All null when no rate exists (the
 * reports then list the money apart, in its own currency).
 */
export async function freezeReporting(
  em: EntityManager,
  amountMinor: number,
  currency: string,
  reporting: string,
  at: Date,
): Promise<ReportingColumns> {
  if (currency === reporting)
    return {
      reportingCurrency: reporting,
      fxRateToReporting: 1,
      reportingAmountMinor: amountMinor,
      fxRateSource: "identity",
      fxFetchedAt: at,
    };
  // shortcut: card payments should take Stripe's balance-transaction rate (D-2); ECB until then.
  const rows = await em.execute<{ per_eur: Record<string, number>; fetched_at: Date }[]>(
    `SELECT per_eur, fetched_at FROM fx_rates
      WHERE source = 'ecb' AND day <= ?::date ORDER BY day DESC LIMIT 1`,
    [at.toISOString().slice(0, 10)],
  );
  const r = rows[0];
  const rate = r ? crossRate(r.per_eur, currency, reporting) : null;
  if (!r || rate === null) return NONE;
  return {
    reportingCurrency: reporting,
    fxRateToReporting: rate,
    reportingAmountMinor: convertMinor(amountMinor, currency, reporting, rate),
    fxRateSource: "ecb",
    fxFetchedAt: new Date(r.fetched_at),
  };
}

/** Upsert one ECB day into the global `fx_rates` cache (redelivery-safe). */
export async function storeEcbRates(daily: EcbDaily): Promise<void> {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO fx_rates (source, day, per_eur, fetched_at) VALUES ('ecb', ?::date, ?::jsonb, now())
       ON CONFLICT (source, day) DO UPDATE SET per_eur = EXCLUDED.per_eur, fetched_at = EXCLUDED.fetched_at`,
      [daily.day, JSON.stringify(daily.perEur)],
    ),
  );
}

/** Internal: fetch ECB's daily reference rates into `fx_rates` (the cron's body). */
export const refreshEcbRates = api(
  { expose: false, method: "POST", path: "/internal/commerce/fx/ecb" },
  async (): Promise<{ day: string | null }> => {
    const res = await fetch(ECB_DAILY_URL);
    const daily = res.ok ? parseEcbDaily(await res.text()) : null;
    if (!daily) {
      warn("ECB reference rates unavailable", { status: res.status });
      return { day: null };
    }
    await storeEcbRates(daily);
    return { day: daily.day };
  },
);

// ECB publishes around 16:00 CET on working days; 15:30 UTC catches it in both CET and CEST.
export const _ecbRates = new CronJob("commerce-fx-ecb", {
  title: "Cache ECB daily reference rates (reporting-currency conversion)",
  schedule: "30 15 * * *",
  endpoint: refreshEcbRates,
});
