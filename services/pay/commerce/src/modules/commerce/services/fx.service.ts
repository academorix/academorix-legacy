import {
  chooseFxQuote,
  convertMinor,
  parseEcbDaily,
  parseEcbHistory,
  type EcbDaily,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";

import type { Tx } from "./op.service";
import type { Settings } from "../../settings/functions/settings.function";

/*
 * FX decision D-2 (rows 2.48 / 2.73): every invoice, payment and refund gets one frozen
 * conversion into the academy's reporting currency (`fx_conversions`, append-only). Card
 * payments use Stripe's balance-transaction rate when Stripe settled into the reporting
 * currency; everything else uses the ECB daily reference rate, cached once a day in the global
 * `fx_rates`; a currency the ECB has none for (KWD) uses the rate the academy entered
 * (`fx_manual_rates`). Public data only — no key, no person.
 */

const ECB_FILES = {
  daily: "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml",
  "hist-90d": "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml",
  hist: "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml",
} as const;
type EcbFile = keyof typeof ECB_FILES;

type EcbFetch = (file: EcbFile) => Promise<string | null>;
let fetchOverride: EcbFetch | null = null;

/** The test seam: answer the ECB fetch from a fixture. Refuses outside `test`. */
export function overrideEcbFetch(f: EcbFetch | null) {
  if (f && appMeta().environment.type !== "test")
    throw new Error("overrideEcbFetch is for tests only");
  fetchOverride = f;
}

async function fetchEcb(file: EcbFile = "daily"): Promise<string | null> {
  if (fetchOverride) return fetchOverride(file);
  if (appMeta().environment.type === "test") return null; // tests never reach the network
  try {
    const r = await fetch(ECB_FILES[file], {
      signal: AbortSignal.timeout(file === "hist" ? 30_000 : 5_000),
    });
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
 * Make sure the stored ECB history reaches back to `oldest` (a backfill's earliest movement
 * day): the 90-day file when that covers it, else the full history. Stored days are never
 * rewritten. False when the ECB was unreachable (the backfill converts what it can, retries
 * the rest the next day).
 */
export async function ensureEcbHistory(
  em: EntityManager,
  oldest: string,
  now: Date,
): Promise<boolean> {
  const [have] = await em.execute<{ min: string | null }[]>(
    `SELECT min(rate_date)::text AS min FROM fx_rates`,
  );
  if (have?.min && have.min <= oldest) return true;
  const ninetyDaysAgo = new Date(now.getTime() - 85 * 86_400_000).toISOString().slice(0, 10);
  const days = parseEcbHistory(
    (await fetchEcb(oldest >= ninetyDaysAgo ? "hist-90d" : "hist")) ?? "",
  );
  if (!days.length) return false;
  const rows = days.flatMap((d) =>
    Object.entries(d.perEur).map(([c, r]) => [d.date, c, r, now] as const),
  );
  // Chunked: the full history is ~6,000 days × ~30 currencies.
  for (let i = 0; i < rows.length; i += 2_000) {
    const chunk = rows.slice(i, i + 2_000);
    await em.execute(
      `INSERT INTO fx_rates (rate_date, currency, per_eur, fetched_at)
       VALUES ${chunk.map(() => "(?::date, ?, ?, ?)").join(", ")}
       ON CONFLICT (rate_date, currency) DO NOTHING`,
      chunk.flat(),
    );
  }
  return true;
}

/** The ECB publication in effect on `day` (the latest on or before it); null before the history. */
export async function ecbRatesOn(
  em: EntityManager,
  day: string,
): Promise<(EcbDaily & { fetchedAt: Date }) | null> {
  const rows = await em.execute<
    { rate_date: string; currency: string; per_eur: string; fetched_at: string | Date }[]
  >(
    `SELECT rate_date::text AS rate_date, currency, per_eur::text AS per_eur, fetched_at
       FROM fx_rates
      WHERE rate_date = (SELECT max(rate_date) FROM fx_rates WHERE rate_date <= ?::date)`,
    [day],
  );
  if (!rows.length) return null;
  return {
    date: rows[0]!.rate_date,
    perEur: Object.fromEntries(rows.map((r) => [r.currency, Number(r.per_eur)])),
    fetchedAt: new Date(Math.max(...rows.map((r) => new Date(r.fetched_at).getTime()))),
  };
}

/** The academy's entered rate `from → to` in effect on `day` (the newest entry wins), or null. */
export async function manualRateOn(
  em: EntityManager,
  from: string,
  to: string,
  day: string,
): Promise<{ rate: number; rateDate: string; fetchedAt: Date } | null> {
  const [r] = await em.execute<{ rate: string; rate_date: string; created_at: string | Date }[]>(
    `SELECT rate::text AS rate, rate_date::text AS rate_date, created_at
       FROM fx_manual_rates
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND from_currency = ? AND to_currency = ? AND rate_date <= ?::date
      ORDER BY rate_date DESC, id DESC LIMIT 1`,
    [from, to, day],
  );
  return r
    ? { rate: Number(r.rate), rateDate: r.rate_date, fetchedAt: new Date(r.created_at) }
    : null;
}

/**
 * Freeze one movement's conversion into `to`. A replay is a no-op (one row per subject). The
 * sources in order: identity, Stripe's settlement, the ECB, the academy's entered rate. When none
 * has a rate nothing is stored and false is returned (the daily backfill, fx-backfill.ts, retries).
 *
 * `on`: a backfill of a movement written earlier — the ECB publication in effect that day (from
 * the stored history) instead of today's, and the academy's rate in effect that day.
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
    on?: string;
  },
): Promise<boolean> {
  const day = p.on ?? tx.today;
  const base = { from: p.currency, to: p.to, day };
  let quote = chooseFxQuote({ ...base, stripe: p.on ? null : p.stripe });
  let fetchedAt = tx.now;
  if (!quote) {
    const ecb = p.on ? await ecbRatesOn(tx.em, day) : await ecbRates(tx.em, tx.now);
    quote = chooseFxQuote({ ...base, ecb });
    if (quote && ecb) fetchedAt = ecb.fetchedAt;
    if (!quote) {
      const manual = await manualRateOn(tx.em, p.currency, p.to, day);
      quote = chooseFxQuote({ ...base, manual });
      if (quote && manual) fetchedAt = manual.fetchedAt;
    }
  }
  if (!quote) {
    warn("fx: no rate", { from: p.currency, to: p.to, subject: p.subject });
    return false;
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
  return true;
}

/** One frozen conversion row, for the events (null: none frozen — an old row or no rate then). */
export interface FrozenFx {
  currency: string;
  rate: number;
  source: string;
  fetchedAt: Date;
  amountMinor: number;
  /** A payment's posting key (a payment's own row); absent on the invoice's and a refund's. */
  subjectKey?: string;
}

const toFrozen = (r: {
  subject_key?: string;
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
  ...(r.subject_key ? { subjectKey: r.subject_key } : {}),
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
      subject_key: string;
      to_currency: string;
      rate: string;
      source: string;
      fetched_at: string | Date;
      reporting_amount_minor: string;
    }[]
  >(
    `SELECT subject, subject_key, to_currency, rate::text AS rate, source, fetched_at,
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
