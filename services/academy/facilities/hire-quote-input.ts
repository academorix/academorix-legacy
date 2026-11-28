/*
 * Venue income, slice 3: the PURE checks of what a manager types into a quote: the hirer's details and the free lines of a
 * sponsorship, group deal or other quote. They return the cleaned value or the message to refuse with, and never throw, so
 * they are tested without Encore; `hire-shared.ts` turns a refusal into the coded error. A hirer's name, email and phone
 * are personal data: no message here repeats what was typed.
 */

import {
  HIRE_HOURS_CEILING,
  HIRE_HOURS_DEFAULT,
  HIRE_HOURS_MIN,
  QUOTE_VALID_DEFAULT_DAYS,
  QUOTE_VALID_LIMIT_DAYS,
  QUOTE_VALID_MAX_DAYS,
  QUOTE_VALID_MIN_DAYS,
} from "./settings-definitions";

const DAY_MS = 86_400_000;

/**
 * The academy's quote-validity ceiling from its stored Setting Value (`facilities.hire.quoteValidMaxDays`, ACA-1501): a whole
 * number of days from 1 to `QUOTE_VALID_LIMIT_DAYS`; anything else (unset, malformed, out of range) is the default 90.
 */
export function quoteValidMaxDaysOf(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= QUOTE_VALID_MIN_DAYS &&
    value <= QUOTE_VALID_LIMIT_DAYS
    ? value
    : QUOTE_VALID_MAX_DAYS;
}

/**
 * Whether a quote may stay open until `validUntil` when made or replaced at `now` under the academy's ceiling of `maxDays`:
 * null when it may, else the message to refuse with. A ceiling that is not a whole number from 1 to `QUOTE_VALID_LIMIT_DAYS`
 * is never clamped: it falls back to the default 90, the same rule as `quoteValidMaxDaysOf`.
 */
export function validUntilProblem(validUntil: Date, now: Date, maxDays: number): string | null {
  const days = quoteValidMaxDaysOf(maxDays);
  if (Number.isNaN(validUntil.getTime()) || validUntil.getTime() <= now.getTime())
    return "a quote must stay open until a time in the future";
  if (validUntil.getTime() > now.getTime() + days * DAY_MS)
    return `a quote can stay open for ${days} days at most`;
  return null;
}

/**
 * The academy's hire rules as quotes use them (VN-4, CTO decision 26 Nov 2026), each read from its Setting Value with the
 * declared default where nothing usable is stored.
 */
export interface HireRules {
  /** The longest a quote may stay open, days (`facilities.hire.quoteValidMaxDays`, 90 by default). */
  quoteValidMaxDays: number;
  /** How long a new quote stays open when no date is given, days (`facilities.hire.quoteValidDefaultDays`, 7 by default). */
  quoteValidDefaultDays: number;
  /** The longest single hire, hours (`facilities.hire.maxHireHours`, 24 by default, at most 14 days). */
  maxHireHours: number;
}

/** The default validity from a stored Setting Value: a whole number of days from 1 to the platform cap, else 7. */
export function quoteValidDefaultDaysOf(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= QUOTE_VALID_MIN_DAYS &&
    value <= QUOTE_VALID_LIMIT_DAYS
    ? value
    : QUOTE_VALID_DEFAULT_DAYS;
}

/** The longest single hire from a stored Setting Value: a whole number of hours from 1 to 336 (14 days), else 24. */
export function maxHireHoursOf(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= HIRE_HOURS_MIN &&
    value <= HIRE_HOURS_CEILING
    ? value
    : HIRE_HOURS_DEFAULT;
}

/** The rules from the academy's `facilities.*` Setting Values. */
export function hireRulesFrom(entries: readonly { key: string; value: unknown }[]): HireRules {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  return {
    quoteValidMaxDays: quoteValidMaxDaysOf(v("facilities.hire.quoteValidMaxDays")),
    quoteValidDefaultDays: quoteValidDefaultDaysOf(v("facilities.hire.quoteValidDefaultDays")),
    maxHireHours: maxHireHoursOf(v("facilities.hire.maxHireHours")),
  };
}

/**
 * When a quote made at `now` without a date of its own stops being open: the academy's default validity, cut to its ceiling
 * when the ceiling is shorter (so a quote made this way always passes `validUntilProblem`).
 */
export function defaultValidUntil(now: Date, defaultDays: number, maxDays: number): Date {
  const days = Math.min(quoteValidDefaultDaysOf(defaultDays), quoteValidMaxDaysOf(maxDays));
  return new Date(now.getTime() + days * DAY_MS);
}

/** A quote's free lines, at most. */
export const QUOTE_LINES_MAX = 50;
export const LINE_NAME_MAX = 80;
/** The most one line's unit price or amount can be, integer minor units (AED 10,000,000.00). */
export const UNIT_MINOR_MAX = 1_000_000_000;
export const LINE_MINOR_MAX = 1_000_000_000;

export interface HireQuoteFreeLineInput {
  /** 1 to 80 characters, shown on the quote. Never put a person's details here. */
  name: string;
  /** More than 0, at most two decimals. */
  quantity: number;
  /** Integer minor units per unit. */
  unitMinor: number;
}

export interface HirerInput {
  hirerName?: unknown;
  hirerEmail?: unknown;
  hirerOrganisation?: unknown;
  hirerPhone?: unknown;
}

export interface CleanHirer {
  hirerName: string;
  hirerOrganisation: string | null;
  hirerEmail: string;
  hirerPhone: string | null;
}

export interface CleanFreeLine {
  key: string;
  name: string;
  quantity: number;
  unitMinor: number;
  amountMinor: number;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

/** Control characters, line breaks and the Unicode line separators: never in a name, an address or a line's text (slice 4 puts them in email headers and HTML). */
export function hasControl(text: string): boolean {
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 32 || c === 127 || c === 0x2028 || c === 0x2029) return true;
  }
  return false;
}

/** The hirer's details, trimmed and checked. */
export function checkHirer(input: HirerInput): Checked<CleanHirer> {
  const name = typeof input.hirerName === "string" ? input.hirerName.trim() : "";
  if (!name || name.length > 120 || hasControl(name))
    return {
      ok: false,
      message: "give the hirer's name, 1 to 120 characters, with no line breaks",
    };
  const email = typeof input.hirerEmail === "string" ? input.hirerEmail.trim() : "";
  if (email.length > 254 || hasControl(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { ok: false, message: "give the hirer's email address, like name@example.com" };
  const org = input.hirerOrganisation == null ? "" : String(input.hirerOrganisation).trim();
  if (org.length > 120 || hasControl(org))
    return {
      ok: false,
      message: "keep the organisation name under 120 characters, with no line breaks",
    };
  const phone = input.hirerPhone == null ? "" : String(input.hirerPhone).trim();
  if (phone && !/^\+?[0-9 ()\-.]{5,30}$/.test(phone))
    return {
      ok: false,
      message:
        "give the hirer's phone number with digits only (5 to 30 characters), or leave it out",
    };
  return {
    ok: true,
    value: {
      hirerName: name,
      hirerOrganisation: org || null,
      hirerEmail: email,
      hirerPhone: phone || null,
    },
  };
}

/** The lines of a sponsorship, group deal or other quote: each amount is computed here, rounded once per line. */
export function checkFreeLines(raw: unknown): Checked<CleanFreeLine[]> {
  const lines = Array.isArray(raw) ? (raw as HireQuoteFreeLineInput[]) : [];
  if (lines.length < 1 || lines.length > QUOTE_LINES_MAX)
    return { ok: false, message: `a quote needs 1 to ${QUOTE_LINES_MAX} lines` };
  const out: CleanFreeLine[] = [];
  for (const [i, l] of lines.entries()) {
    const name = typeof l?.name === "string" ? l.name.trim() : "";
    if (!name || name.length > LINE_NAME_MAX || hasControl(name))
      return {
        ok: false,
        message: `line ${i + 1} needs a name of 1 to ${LINE_NAME_MAX} characters, with no line breaks`,
      };
    const q = l.quantity;
    if (
      typeof q !== "number" ||
      !Number.isFinite(q) ||
      q <= 0 ||
      q > 100_000 ||
      Math.round(q * 100) / 100 !== q
    )
      return {
        ok: false,
        message: `line ${i + 1} needs a quantity above 0 with at most two decimals`,
      };
    const u = l.unitMinor;
    if (!Number.isSafeInteger(u) || u < 0 || u > UNIT_MINOR_MAX)
      return {
        ok: false,
        message: `line ${i + 1} needs a unit price as a whole amount of at least 0`,
      };
    // Integer arithmetic: the quantity has at most two decimals, so hundredths are whole numbers and the
    // product is exact. (Math.round(q * u) is not: 0.29 x 50 is 14.499999999999998 and rounded to 14, not 15.)
    const hundredths = Math.round(q * 100);
    if (hundredths * u > LINE_MINOR_MAX * 100)
      return { ok: false, message: `line ${i + 1} is too large: split it into smaller lines` };
    const amountMinor = Math.floor((hundredths * u + 50) / 100); // half up
    if (amountMinor > LINE_MINOR_MAX)
      return { ok: false, message: `line ${i + 1} is too large: split it into smaller lines` };
    out.push({ key: `line:${i + 1}`, name, quantity: q, unitMinor: u, amountMinor });
  }
  return { ok: true, value: out };
}
