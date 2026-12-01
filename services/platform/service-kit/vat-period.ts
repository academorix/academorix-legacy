import { addYears } from "./retention-sweep";

/*
 * VAT periods, for the financial-record retention sweeps (owner decision P-7,
 * apps/academorix/help/src/internal/policies/tenant-erasure.md). A record belongs to the VAT period its own date falls in:
 * UAE calendar quarters (Jan-Mar, Apr-Jun, Jul-Sep, Oct-Dec) unless the academy's
 * `tax.vat.period` setting says `monthly`. Periods are counted in UTC. A record is kept until
 * `retention.financial.years` (five at least) after the END of its period, not after erasure began.
 */
export type VatPeriodKind = "quarterly" | "monthly";

export const VAT_PERIOD_KINDS: readonly VatPeriodKind[] = ["quarterly", "monthly"];

/** Anything but an explicit `monthly` is quarterly (the UAE default). */
export function parseVatPeriod(raw: unknown): VatPeriodKind {
  return raw === "monthly" ? "monthly" : "quarterly";
}

/** The first instant (UTC) of the VAT period `date` falls in. */
export function vatPeriodStart(date: Date, kind: VatPeriodKind): Date {
  const month = date.getUTCMonth();
  const first = kind === "monthly" ? month : month - (month % 3);
  return new Date(Date.UTC(date.getUTCFullYear(), first, 1));
}

/** The first instant of the period after the one `date` is in (the period's end, exclusive). */
export function vatPeriodEnd(date: Date, kind: VatPeriodKind): Date {
  const s = vatPeriodStart(date, kind);
  return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + (kind === "monthly" ? 1 : 3), 1));
}

/**
 * The exclusive upper bound for purging: a record dated strictly before it belongs to a VAT
 * period that ended at least `years` ago (`end + years <= now`). It is the start of the period
 * that `years` before `now` falls in; every earlier period had fully ended by then. A caller
 * deletes `WHERE <record date> < cutoff`.
 */
export function vatRetentionCutoff(now: Date, years: number, kind: VatPeriodKind): Date {
  return vatPeriodStart(addYears(now, -years), kind);
}

/** Whether a record dated `recordDate` is past its retention (its period ended `years` ago). */
export function vatRecordExpired(
  recordDate: Date,
  now: Date,
  years: number,
  kind: VatPeriodKind,
): boolean {
  return addYears(vatPeriodEnd(recordDate, kind), years).getTime() <= now.getTime();
}
