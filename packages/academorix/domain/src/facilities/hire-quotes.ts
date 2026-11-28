/**
 * Income from the venue (wave 6): the pure rules of the hire chain: a space's ending, extras, who may hire, the
 * booking window, a quote's lines, totals and status flow. Integer minor units throughout; VAT through commerce's one
 * rule (`computeTax`, per line, the currency's card step), so a quote's totals are the invoice's; no I/O, no clock (the
 * caller passes "now"). Hire is priced VAT included, a sponsorship
 * or a rent invoice shows VAT as a line (VAT "added"). Money moves elsewhere (commerce and Pay): nothing here takes it.
 */
import {
  mulDivRound,
  providerAmountProblem,
  providerStepMinor,
  roundToStepMinor,
} from "../commerce/amounts";
import { computeTax, type TaxPolicy } from "../commerce/tax";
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
 * Where a request goes. Under 18 never hires (the hirer is an adult; a club or company names its accepting adult). Unless
 * the caller says in so many words that NOBODY under 18 will take part (an explicit `false`), the request goes to the
 * academy for approval and nothing is charged, whatever the space's ending, because the safeguarding rules (zones,
 * times, the visitor log) must apply first: a missing, null or odd answer never reaches "book and pay". An ending that
 * is none of the three is refused (fail closed), never passed on. The inputs are `unknown` because they come from a
 * request or a stored row, not from the type system.
 */
export function hireRoute(input: {
  ending: unknown;
  hirerIsAdult: unknown;
  minorsTakePart: unknown;
}): HireRoute {
  if (input.hirerIsAdult !== true) return "refused";
  if (!isHireEnding(input.ending)) return "refused";
  if (input.minorsTakePart !== false) return "approval";
  return input.ending;
}

/** The terms the academy sets on a space for hire. */
export interface HireTerms {
  ending: HireEnding;
  /** The shortest hire, minutes. */
  minMinutes: number;
  /**
   * The longest hire, minutes: a whole number of quarter hours from `minMinutes` up to a day. Absent means the
   * general limit (`MAX_HIRE_HOURS`); the stored column arrives with the terms step.
   */
  maxMinutes?: number;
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
  if (t.maxMinutes !== undefined) {
    if (
      !Number.isSafeInteger(t.maxMinutes) ||
      t.maxMinutes % 15 !== 0 ||
      t.maxMinutes < t.minMinutes ||
      t.maxMinutes > MAX_HIRE_HOURS * 60
    )
      return "The longest hire is a whole number of quarter hours, from the shortest hire up to a day";
  }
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
/**
 * One hire window is at most this many hours by default (a day of use); a longer use is quoted as a recurring hire. An
 * academy may set its own longest hire (VN-4, CTO decision 26 Nov 2026), never past `HIRE_HOURS_LIMIT` (14 days).
 */
export const MAX_HIRE_HOURS = 24;
/** The platform's ceiling on an academy's longest single hire, hours (14 days). */
export const HIRE_HOURS_LIMIT = 14 * 24;

/** An academy's longest single hire, hours: a whole number from 1 to `HIRE_HOURS_LIMIT`, else the default `MAX_HIRE_HOURS`. */
export const hireHoursLimitOf = (hours: unknown): number =>
  typeof hours === "number" &&
  Number.isSafeInteger(hours) &&
  hours >= 1 &&
  hours <= HIRE_HOURS_LIMIT
    ? hours
    : MAX_HIRE_HOURS;
/** An extra may be taken this many times in one booking (two goals, four referees). */
export const MAX_EXTRA_COUNT = 100;

/**
 * Why a requested window is not allowed on these terms, or null (too short, too long, too soon, too far ahead, not ordered).
 * `maxHours` is the academy's longest single hire (24 unless it set another; see `hireHoursLimitOf`).
 */
export function windowProblem(
  terms: HireTerms,
  now: Iso,
  start: Iso,
  end: Iso,
  maxHours: number = MAX_HIRE_HOURS,
): string | null {
  const n = Date.parse(now);
  const s = Date.parse(start);
  const e = Date.parse(end);
  if (![n, s, e].every(Number.isFinite) || e <= s) return "The end must be after the start";
  const limit = hireHoursLimitOf(maxHours);
  if (e - s > limit * HOUR_MS)
    return `A hire can last ${limit} hours at most: quote a longer use as a recurring hire`;
  if ((e - s) / 60_000 < terms.minMinutes)
    return `The shortest hire is ${terms.minMinutes} minutes`;
  if (terms.maxMinutes !== undefined && (e - s) / 60_000 > terms.maxMinutes)
    return `The longest hire is ${terms.maxMinutes} minutes`;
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

/**
 * The lines of a hire quote: the space by band (peak, off-peak), then each chosen extra. An extra's `count` (default 1)
 * must be a whole number from 1 to `MAX_EXTRA_COUNT`; anything else throws, so a bad count is never rounded into a charge.
 */
export function hireQuoteLines(input: {
  pricing: FacilityPricing;
  start: Iso;
  end: Iso;
  timeZone: string;
  extras: readonly { extra: HireExtra; count?: number }[];
}): { lines: HireQuoteLine[]; minutes: number } {
  const q = quoteFacility(input.pricing, input.start, input.end, input.timeZone);
  // KWD / BHD / OMR (…) take amounts ending in 0: each line is rounded once to the currency's step, as the invoice does
  const step = providerStepMinor(input.pricing.currency);
  const lines: HireQuoteLine[] = q.lines.map((l) => ({
    key: l.band === "peak" ? "space.peak" : "space.off_peak",
    quantity: l.minutes / 60,
    unitMinor: l.hourlyMinor,
    amountMinor: roundToStepMinor(l.amountMinor, step),
  }));
  for (const { extra, count } of input.extras) {
    const n = count === undefined ? 1 : count;
    // never charged as a "1" by rounding: 0, a negative, a fraction, NaN or a non-number is a refusal
    if (!Number.isInteger(n) || n < 1 || n > MAX_EXTRA_COUNT)
      throw new Error(
        `An extra's count is a whole number from 1 to ${MAX_EXTRA_COUNT} (${extra.name || extra.id})`,
      );
    if (extra.unit === "hour")
      // hours times the count; the amount is rounded once on the line (never per hour), so quantity x unit is the amount
      // to within half a minor unit
      lines.push({
        key: `extra:${extra.id}`,
        quantity: (q.minutes / 60) * n,
        unitMinor: extra.priceMinor,
        amountMinor: roundToStepMinor(Math.round((extra.priceMinor * q.minutes * n) / 60), step),
      });
    else
      lines.push({
        key: `extra:${extra.id}`,
        quantity: n,
        unitMinor: extra.priceMinor,
        amountMinor: roundToStepMinor(extra.priceMinor * n, step),
      });
  }
  return { lines, minutes: q.minutes };
}

export interface QuoteMoney {
  /** "included": the lines already hold VAT (a hire). "added": VAT is a line on top (a sponsorship, a rent invoice). */
  vat: { mode: "included" | "added"; rateBps: number };
  /** The quote's ISO currency: it sets the card step (KWD / BHD / OMR amounts end in 0), exactly as the invoice's does. */
  currency: string;
  lines: readonly Pick<HireQuoteLine, "amountMinor">[];
  /** A refundable deposit, separate from the lines, never part of the VAT base (0 = none). */
  depositMinor?: number;
  /** The share of the total paid to confirm, in basis points: 10000 for a hire, 5000 by default for the rest. */
  payToConfirmBps: number;
  /**
   * How the academy rounds VAT (its setting `tax.rounding`): per `line` (the default) or once on the `document`.
   * The invoice follows it, so the quote must too or the two differ by a fils.
   */
  rounding?: TaxPolicy["rounding"];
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

/**
 * A quote's totals, through the invoice's own rule: `computeTax` with the quote's currency, VAT per LINE half-up then
 * summed, or once on the document when the academy's `tax.rounding` says so (a hire's lines are VAT included: gross
 * entry; a sponsorship's are net: VAT added), every figure on the
 * currency's card step. So a quote's net, VAT and total equal what commerce issues for the same lines, to the fils.
 * A deposit that is off the card step is refused (a charge is never rounded at charge time); the share paid to confirm
 * is rounded half-up to the step.
 */
export function quoteTotals(m: QuoteMoney): QuoteTotals {
  if (typeof m.currency !== "string" || !/^[A-Za-z]{3}$/.test(m.currency))
    throw new Error("A quote needs a three-letter currency");
  m.lines.forEach((l, i) => whole(l.amountMinor, `Line ${i + 1}`));
  whole(m.depositMinor ?? 0, "The deposit");
  const depositProblem = providerAmountProblem(m.depositMinor ?? 0, m.currency);
  if (depositProblem) throw new Error(`The deposit: ${depositProblem}`);
  if (!Number.isInteger(m.vat.rateBps) || m.vat.rateBps < 0)
    throw new Error("The VAT rate must be whole basis points");
  if (!Number.isInteger(m.payToConfirmBps) || m.payToConfirmBps < 0 || m.payToConfirmBps > 10_000)
    throw new Error("Pay to confirm is 0 to 100 percent");
  const t = computeTax(
    m.lines.map((l) => ({ quantity: 1, unitMinor: l.amountMinor, discountMinor: 0 })),
    m.vat.rateBps,
    // The ENTRY is the quote's own rule (a hire is priced VAT included, a sponsorship adds VAT: the brief), not the
    // academy's `tax.priceEntry`; the ROUNDING is the academy's.
    { entry: m.vat.mode === "included" ? "gross" : "net", rounding: m.rounding ?? "line" },
    m.currency,
  );
  const depositMinor = m.depositMinor ?? 0;
  const payToConfirmMinor = roundToStepMinor(
    mulDivRound(t.total, m.payToConfirmBps, 10_000),
    providerStepMinor(m.currency),
  );
  return {
    subtotalMinor: t.subtotal,
    netMinor: t.net,
    vatMinor: t.tax,
    totalMinor: t.total,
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

/**
 * A quote can be accepted only from sent or viewed and only while it is open: a quote past its validity is never
 * accepted, whatever its stored status says (a job may not have marked it expired yet). Slice 4's hirer endpoint calls this.
 */
export const canAcceptQuote = (from: QuoteStatus, validUntil: Iso, now: Iso): boolean =>
  canMoveQuote(from, "accepted") && !quoteExpired(validUntil, now);

/** `QT-2026-0047`: the year and a number per academy and year, four digits at least. */
export function formatQuoteNumber(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 9999)
    throw new Error("A quote number needs a four-digit year");
  if (!Number.isInteger(seq) || seq < 1) throw new Error("A quote number starts at 1");
  return `QT-${year}-${String(seq).padStart(4, "0")}`;
}

/**
 * A quote is open to accept until the end of its validity day (the academy's zone is the caller's). A date that cannot be
 * read counts as expired: the rule fails closed.
 */
export const quoteExpired = (validUntil: Iso, now: Iso): boolean =>
  !(Date.parse(now) <= Date.parse(validUntil));
