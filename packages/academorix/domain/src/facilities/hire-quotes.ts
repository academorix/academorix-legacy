/**
 * Income from the venue (wave 6): the pure rules of the hire chain: a space's ending, extras, who may hire, the
 * booking window, a quote's lines, totals and status flow. Integer minor units throughout; VAT through commerce's one
 * rule (`splitGross`, `vatOnNet`); no I/O, no clock (the caller passes "now"). Hire is priced VAT included, a sponsorship
 * or a rent invoice shows VAT as a line (VAT "added"). Money moves elsewhere (commerce and Pay): nothing here takes it.
 */
import { splitGross, vatOnNet } from "../commerce/tax";
import type { Iso } from "../ids";
import { quoteFacility, type FacilityPricing } from "./pricing";

// --- the three endings of a space, and who may hire --------------------------------------------------

/** How a hire of a space ends (an academy setting per space): pay now, ask for a quote, or "we will contact you". */
export const HIRE_ENDINGS = ["book_pay", "quote", "contact"] as const;
export type HireEnding = (typeof HIRE_ENDINGS)[number];
export const isHireEnding = (v: unknown): v is HireEnding =>
  typeof v === "string" && (HIRE_ENDINGS as readonly string[]).includes(v);

export type HireRoute = HireEnding | "approval" | "refused";

/**
 * Where a request goes. Under 18 never hires (the hirer is an adult; a club or company names its accepting adult). When
 * anyone under 18 will take part the request goes to the academy for approval and nothing is charged, whatever the
 * space's ending, because the safeguarding rules (zones, times, the visitor log) must apply first.
 */
export function hireRoute(input: {
  ending: HireEnding;
  hirerIsAdult: boolean;
  minorsTakePart: boolean;
}): HireRoute {
  if (!input.hirerIsAdult) return "refused";
  if (input.minorsTakePart) return "approval";
  return input.ending;
}

/** The terms the academy sets on a space for hire. */
export interface HireTerms {
  ending: HireEnding;
  /** The shortest hire, minutes. */
  minMinutes: number;
  /** Bookable from this many hours ahead… */
  leadMinHours: number;
  /** …to this many days ahead. */
  leadMaxDays: number;
}

export function validateTerms(t: HireTerms): string | null {
  if (!isHireEnding(t.ending))
    return "The ending must be book and pay now, ask for a quote, or we will contact you";
  if (
    !Number.isSafeInteger(t.minMinutes) ||
    t.minMinutes < 15 ||
    t.minMinutes % 15 !== 0 ||
    t.minMinutes > MAX_MIN_MINUTES
  )
    return "The shortest hire is a whole number of quarter hours, from 15 minutes to a day";
  if (
    !Number.isSafeInteger(t.leadMinHours) ||
    t.leadMinHours < 0 ||
    t.leadMinHours > MAX_LEAD_MIN_HOURS
  )
    return "The earliest booking time is a whole number of hours, from 0 to a year";
  if (!Number.isSafeInteger(t.leadMaxDays) || t.leadMaxDays < 1 || t.leadMaxDays > 366)
    return "How far ahead people may book is 1 to 366 days";
  if (t.leadMaxDays * 24 <= t.leadMinHours)
    return "The latest booking day must be after the earliest";
  return null;
}

const HOUR_MS = 3_600_000;

/** The largest values the academy may set (a typo guard that is also the column's range): a day, a year, AED 100,000.00. */
export const MAX_MIN_MINUTES = 24 * 60;
export const MAX_LEAD_MIN_HOURS = 366 * 24;
export const MAX_EXTRA_PRICE_MINOR = 10_000_000;
/** An extra may be taken this many times in one booking (two goals, four referees). */
export const MAX_EXTRA_COUNT = 100;

/** Why a requested window is not allowed on these terms, or null (too short, too soon, too far ahead, not ordered). */
export function windowProblem(terms: HireTerms, now: Iso, start: Iso, end: Iso): string | null {
  const n = Date.parse(now);
  const s = Date.parse(start);
  const e = Date.parse(end);
  if (![n, s, e].every(Number.isFinite) || e <= s) return "The end must be after the start";
  if ((e - s) / 60_000 < terms.minMinutes)
    return `The shortest hire is ${terms.minMinutes} minutes`;
  if (s - n < terms.leadMinHours * HOUR_MS)
    return `Bookings need at least ${terms.leadMinHours} hours' notice`;
  if (s - n > terms.leadMaxDays * 24 * HOUR_MS)
    return `Bookings open ${terms.leadMaxDays} days ahead at most`;
  return null;
}

// --- extras ---------------------------------------------------------------------------------------

export const EXTRA_KINDS = ["lights", "equipment", "person", "room"] as const;
export type ExtraKind = (typeof EXTRA_KINDS)[number];
/** An extra is priced an hour of the hire, or once a booking. */
export const EXTRA_UNITS = ["hour", "booking"] as const;
export type ExtraUnit = (typeof EXTRA_UNITS)[number];

export interface HireExtra {
  id: string;
  name: string;
  kind: ExtraKind;
  /** Minor units per unit. */
  priceMinor: number;
  unit: ExtraUnit;
}

export function validateExtra(
  e: Pick<HireExtra, "name" | "kind" | "priceMinor" | "unit">,
): string | null {
  if (!e.name.trim() || e.name.trim().length > 80)
    return "An extra needs a name of 1 to 80 characters";
  if (!(EXTRA_KINDS as readonly string[]).includes(e.kind))
    return "An extra is lights, equipment, a person or a room";
  if (!(EXTRA_UNITS as readonly string[]).includes(e.unit))
    return "An extra is priced an hour or a booking";
  if (
    !Number.isSafeInteger(e.priceMinor) ||
    e.priceMinor < 0 ||
    e.priceMinor > MAX_EXTRA_PRICE_MINOR
  )
    return "The price must be a whole amount from 0 to 100,000.00";
  return null;
}

// --- a quote's lines and totals ------------------------------------------------------------------

export type QuoteKind = "hire" | "sponsorship" | "group_deal" | "other";
export const QUOTE_KINDS: readonly QuoteKind[] = ["hire", "sponsorship", "group_deal", "other"];

export interface HireQuoteLine {
  /** A stable key the screen translates: "space.peak", "space.off_peak", "extra:<id>" or a free name for other kinds. */
  key: string;
  /** Hours (minutes / 60) or a count; shown as written. */
  quantity: number;
  unitMinor: number;
  amountMinor: number;
}

/** The lines of a hire quote: the space by band (peak, off-peak), then each chosen extra. */
export function hireQuoteLines(input: {
  pricing: FacilityPricing;
  start: Iso;
  end: Iso;
  timeZone: string;
  extras: readonly { extra: HireExtra; count?: number }[];
}): { lines: HireQuoteLine[]; minutes: number } {
  const q = quoteFacility(input.pricing, input.start, input.end, input.timeZone);
  const lines: HireQuoteLine[] = q.lines.map((l) => ({
    key: l.band === "peak" ? "space.peak" : "space.off_peak",
    quantity: l.minutes / 60,
    unitMinor: l.hourlyMinor,
    amountMinor: l.amountMinor,
  }));
  for (const { extra, count } of input.extras) {
    const n = Math.min(MAX_EXTRA_COUNT, Math.max(1, Math.trunc(count ?? 1)));
    if (extra.unit === "hour")
      // hours times the count; the amount is rounded once on the line (never per hour), so quantity x unit is the amount
      // to within half a minor unit
      lines.push({
        key: `extra:${extra.id}`,
        quantity: (q.minutes / 60) * n,
        unitMinor: extra.priceMinor,
        amountMinor: Math.round((extra.priceMinor * q.minutes * n) / 60),
      });
    else
      lines.push({
        key: `extra:${extra.id}`,
        quantity: n,
        unitMinor: extra.priceMinor,
        amountMinor: extra.priceMinor * n,
      });
  }
  return { lines, minutes: q.minutes };
}

export interface QuoteMoney {
  /** "included": the lines already hold VAT (a hire). "added": VAT is a line on top (a sponsorship, a rent invoice). */
  vat: { mode: "included" | "added"; rateBps: number };
  lines: readonly Pick<HireQuoteLine, "amountMinor">[];
  /** A refundable deposit, separate from the lines, never part of the VAT base (0 = none). */
  depositMinor?: number;
  /** The share of the total paid to confirm, in basis points: 10000 for a hire, 5000 by default for the rest. */
  payToConfirmBps: number;
}

export interface QuoteTotals {
  subtotalMinor: number;
  netMinor: number;
  vatMinor: number;
  totalMinor: number;
  depositMinor: number;
  payToConfirmMinor: number;
  /** Paid now to confirm: the share of the total plus the deposit. */
  dueNowMinor: number;
}

const whole = (n: number, what: string) => {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error(`${what} must be a whole amount of at least 0`);
};

export function quoteTotals(m: QuoteMoney): QuoteTotals {
  m.lines.forEach((l, i) => whole(l.amountMinor, `Line ${i + 1}`));
  whole(m.depositMinor ?? 0, "The deposit");
  if (!Number.isInteger(m.vat.rateBps) || m.vat.rateBps < 0)
    throw new Error("The VAT rate must be whole basis points");
  if (!Number.isInteger(m.payToConfirmBps) || m.payToConfirmBps < 0 || m.payToConfirmBps > 10_000)
    throw new Error("Pay to confirm is 0 to 100 percent");
  const subtotalMinor = m.lines.reduce((n, l) => n + l.amountMinor, 0);
  let netMinor: number;
  let vatMinor: number;
  let totalMinor: number;
  if (m.vat.mode === "included") {
    const s = splitGross(subtotalMinor, m.vat.rateBps);
    netMinor = s.net;
    vatMinor = s.tax;
    totalMinor = subtotalMinor;
  } else {
    netMinor = subtotalMinor;
    vatMinor = vatOnNet(subtotalMinor, m.vat.rateBps);
    totalMinor = netMinor + vatMinor;
  }
  const depositMinor = m.depositMinor ?? 0;
  const payToConfirmMinor = Math.round((totalMinor * m.payToConfirmBps) / 10_000);
  return {
    subtotalMinor,
    netMinor,
    vatMinor,
    totalMinor,
    depositMinor,
    payToConfirmMinor,
    dueNowMinor: payToConfirmMinor + depositMinor,
  };
}

// --- a quote's life ---------------------------------------------------------------------------------

export type QuoteStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "accepted"
  | "declined"
  | "expired"
  | "replaced";

/** Where a quote may go next. Accepted, declined, expired and replaced are final; a new version replaces a sent one. */
export const QUOTE_NEXT: Readonly<Record<QuoteStatus, readonly QuoteStatus[]>> = {
  draft: ["sent"],
  sent: ["viewed", "accepted", "declined", "expired", "replaced"],
  viewed: ["accepted", "declined", "expired", "replaced"],
  accepted: [],
  declined: [],
  expired: [],
  replaced: [],
};

export const canMoveQuote = (from: QuoteStatus, to: QuoteStatus): boolean =>
  QUOTE_NEXT[from].includes(to);

/** `QT-2026-0047`: the year and a number per academy and year, four digits at least. */
export function formatQuoteNumber(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 9999)
    throw new Error("A quote number needs a four-digit year");
  if (!Number.isInteger(seq) || seq < 1) throw new Error("A quote number starts at 1");
  return `QT-${year}-${String(seq).padStart(4, "0")}`;
}

/** A quote is open to accept until the end of its validity day (the academy's zone is the caller's). */
export const quoteExpired = (validUntil: Iso, now: Iso): boolean =>
  Date.parse(now) > Date.parse(validUntil);
