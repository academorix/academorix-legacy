import { chooseFxQuote, convertMinor, parseEcbDaily, type EcbDaily } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";

import type { Tx } from "./op";
import type { Settings } from "./settings";

/*
 * FX decision D-2 (rows 2.48 / 2.73): every invoice, payment and refund gets one frozen
 * conversion into the academy's reporting currency (`fx_conversions`, append-only). Card
 * payments use Stripe's balance-transaction rate when Stripe settled into the reporting
 * currency; everything else uses the ECB daily reference rate, cached once a day in the global
 * `fx_rates`. Public data only — no key, no person.
 */

const ECB_DAILY = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

type EcbFetch = () => Promise<string | null>;
let fetchOverride: EcbFetch | null = null;

/** The test seam: answer the ECB fetch from a fixture. Refuses outside `test`. */
export function overrideEcbFetch(f: EcbFetch | null) {
  if (f && appMeta().environment.type !== "test")
    throw new Error("overrideEcbFetch is for tests only");
  fetchOverride = f;
}

async function fetchEcb(): Promise<string | null> {
  if (fetchOverride) return fetchOverride();
  if (appMeta().environment.type === "test") return null; // tests never reach the network
  try {
    const r = await fetch(ECB_DAILY, { signal: AbortSignal.timeout(5_000) });
    return r.ok ? await r.text() : null;
  } catch (e) {
    warn("fx: ECB fetch failed", { error: String(e) });
    return null;
  }
}

/** The academy's reporting currency: its own setting, else the invoicing currency. */
export const reportingCurrencyOf = (s: Settings) => s.reportingCurrency ?? s.currency;

/**
 * The latest ECB rates, fetched at most once per UTC day. When the ECB is unreachable the last
 * stored day is used (a weekend or holiday has no new file either); null before the first fetch.
 */
export async function ecbRates(
  em: EntityManager,
  now: Date,
): Promise<(EcbDaily & { fetchedAt: Date }) | null> {
  const stored = async () => {
    const rows = await em.execute<
      { rate_date: string; currency: string; per_eur: string; fetched_at: string | Date }[]
    >(
      `SELECT rate_date::text AS rate_date, currency, per_eur::text AS per_eur, fetched_at
         FROM fx_rates WHERE rate_date = (SELECT max(rate_date) FROM fx_rates)`,
    );
    if (!rows.length) return null;
    return {
      date: rows[0]!.rate_date,
      perEur: Object.fromEntries(rows.map((r) => [r.currency, Number(r.per_eur)])),
      fetchedAt: new Date(Math.max(...rows.map((r) => new Date(r.fetched_at).getTime()))),
    };
  };
  const cached = await stored();
  const today = now.toISOString().slice(0, 10);
  if (cached && cached.fetchedAt.toISOString().slice(0, 10) === today) return cached;
  const parsed = parseEcbDaily((await fetchEcb()) ?? "");
  if (!parsed) return cached;
  const entries = Object.entries(parsed.perEur);
  await em.execute(
    `INSERT INTO fx_rates (rate_date, currency, per_eur, fetched_at)
     VALUES ${entries.map(() => "(?::date, ?, ?, ?)").join(", ")}
     ON CONFLICT (rate_date, currency) DO UPDATE SET fetched_at = EXCLUDED.fetched_at`,
    entries.flatMap(([c, r]) => [parsed.date, c, r, now]),
  );
  return { ...parsed, fetchedAt: now };
}

/**
 * Freeze one movement's conversion into `to`. A replay is a no-op (one row per subject). When no
 * source has a rate (a currency the ECB does not publish, or no ECB data yet) nothing is stored.
 */
export async function freezeFx(
  tx: Pick<Tx, "em" | "now" | "today">,
  p: {
    subject: "invoice" | "payment" | "refund";
    subjectKey: string;
    invoiceId: string;
    currency: string;
    amountMinor: number;
    to: string;
    stripe?: { settlementCurrency: string; exchangeRate: number | null } | null;
  },
): Promise<void> {
  const base = { from: p.currency, to: p.to, day: tx.today };
  let quote = chooseFxQuote({ ...base, stripe: p.stripe });
  let fetchedAt = tx.now;
  if (!quote) {
    const ecb = await ecbRates(tx.em, tx.now);
    quote = chooseFxQuote({ ...base, ecb });
    if (ecb) fetchedAt = ecb.fetchedAt;
  }
  if (!quote) {
    // shortcut: an unconverted movement stays out of converted totals; add a backfill when a source for it exists.
    warn("fx: no rate", { from: p.currency, to: p.to, subject: p.subject });
    return;
  }
  await tx.em.execute(
    `INSERT INTO fx_conversions
       (tenant_id, subject, subject_key, invoice_id, from_currency, to_currency, amount_minor,
        reporting_amount_minor, rate, source, rate_date, fetched_at, created_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::date, ?, ?)
     ON CONFLICT (tenant_id, subject, subject_key) DO NOTHING`,
    [
      p.subject,
      p.subjectKey,
      fromPublicId("invoice", p.invoiceId),
      p.currency,
      p.to,
      p.amountMinor,
      convertMinor(p.amountMinor, p.currency, p.to, quote.rate),
      quote.rate,
      quote.source,
      quote.rateDate,
      fetchedAt,
      tx.now,
    ],
  );
}

/** One frozen conversion row, for the events (null: none frozen — an old row or no rate then). */
export interface FrozenFx {
  currency: string;
  rate: number;
  source: string;
  fetchedAt: Date;
  amountMinor: number;
}

const toFrozen = (r: {
  to_currency: string;
  rate: string;
  source: string;
  fetched_at: string | Date;
  reporting_amount_minor: string;
}): FrozenFx => ({
  currency: r.to_currency,
  rate: Number(r.rate),
  source: r.source,
  fetchedAt: new Date(r.fetched_at),
  amountMinor: Number(r.reporting_amount_minor),
});

/**
 * The frozen conversions of one invoice's movements (invoice, payments), oldest first. Read-only;
 * an invoice-changed event carries them so subscribers never recompute a historic row.
 */
export async function frozenFxOf(
  em: EntityManager,
  invoiceId: string,
): Promise<{ invoice: FrozenFx | null; payments: FrozenFx[] }> {
  const rows = await em.execute<
    {
      subject: string;
      to_currency: string;
      rate: string;
      source: string;
      fetched_at: string | Date;
      reporting_amount_minor: string;
    }[]
  >(
    `SELECT subject, to_currency, rate::text AS rate, source, fetched_at,
            reporting_amount_minor::text AS reporting_amount_minor
       FROM fx_conversions
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND invoice_id = ?
      ORDER BY id`,
    [fromPublicId("invoice", invoiceId)],
  );
  const inv = rows.find((r) => r.subject === "invoice");
  return {
    invoice: inv ? toFrozen(inv) : null,
    payments: rows.filter((r) => r.subject === "payment").map(toFrozen),
  };
}

/** One refund's own frozen conversion (null when none was stored). */
export async function frozenFxOfRefund(
  em: EntityManager,
  refundKey: string,
): Promise<FrozenFx | null> {
  const rows = await em.execute<
    {
      to_currency: string;
      rate: string;
      source: string;
      fetched_at: string | Date;
      reporting_amount_minor: string;
    }[]
  >(
    `SELECT to_currency, rate::text AS rate, source, fetched_at,
            reporting_amount_minor::text AS reporting_amount_minor
       FROM fx_conversions
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND subject = 'refund' AND subject_key = ?`,
    [refundKey],
  );
  return rows[0] ? toFrozen(rows[0]!) : null;
}
