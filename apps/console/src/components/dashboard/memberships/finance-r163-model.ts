/*
 * R1-63 — the plain-words model for plans, booking policies, promotions and freezes. Pure: it
 * turns what the server returned into sentence keys + parameters (the screens translate them),
 * and does the date arithmetic the freeze review needs. It never invents a number or a rule: every
 * figure and limit in a sentence comes from the record it was given, and what the record does not
 * say is left out rather than worded as "anyone" (CN-18b, ACA-1073).
 */

export type SentenceParams = Record<string, string | number>;
export interface Sentence {
  key: string;
  params?: SentenceParams;
}

const P = "console.finance.r163.";

// --- dates ------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
/** The day as UTC milliseconds; NaN for anything that is not a real `YYYY-MM-DD` date. */
const parse = (iso: string): number => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

/** Whole days from `from` to `until`, both included (a one-day freeze is 1). 0 when invalid. */
export function inclusiveDays(from: string, until: string): number {
  if (!from || !until) return 0;
  const n = Math.round((parse(until) - parse(from)) / DAY_MS) + 1;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** `iso` plus `n` days, as YYYY-MM-DD; "" when `iso` is not a date (never throws). */
export function addDays(iso: string, n: number): string {
  const t = parse(iso) + n * DAY_MS;
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "";
}

// --- freeze -----------------------------------------------------------------------------------

export interface FreezeRules {
  minDays: number;
  maxDays: number;
  maxDaysPerYear: number;
  noticeDays: number;
}

/** The freeze days the server says a membership already used in a calendar year (ACA-671). */
export interface FreezeDaysUsed {
  year: number;
  days: number;
}

/**
 * The days already used in the year the freeze starts, or null when that is not known: the server
 * did not answer, or it counted another year than the one the dates fall in (CN-18).
 */
export function usedInFreezeYear(
  from: string,
  used: FreezeDaysUsed | null | undefined,
): number | null {
  if (!used || !from || !Number.isFinite(used.days)) return null;
  return from.slice(0, 4) === String(used.year) ? Math.max(0, used.days) : null;
}

/**
 * The freeze rules the academy set, checked against the dates picked and, for the yearly cap, the
 * freeze days the server says were already used that year (ACA-671, CN-18: they were ignored).
 * These are warnings the review shows: the server decides, and the desk may be allowed past the
 * policy. When the days used are not known, only this freeze is checked against the cap.
 */
export function freezeIssues(
  rules: FreezeRules | null | undefined,
  pick: { from: string; until: string; today: string },
  used?: FreezeDaysUsed | null,
): Sentence[] {
  if (!rules) return [];
  const days = inclusiveDays(pick.from, pick.until);
  const out: Sentence[] = [];
  if (days > 0 && rules.minDays > 0 && days < rules.minDays)
    out.push({ key: `${P}freeze.issue.min`, params: { days: rules.minDays } });
  if (days > 0 && rules.maxDays > 0 && days > rules.maxDays)
    out.push({ key: `${P}freeze.issue.max`, params: { days: rules.maxDays } });
  const before = usedInFreezeYear(pick.from, used);
  if (days > 0 && rules.maxDaysPerYear > 0) {
    if (before !== null && before + days > rules.maxDaysPerYear)
      out.push({
        key: `${P}freeze.issue.yearLeft`,
        params: { left: Math.max(0, rules.maxDaysPerYear - before), days: rules.maxDaysPerYear },
      });
    else if (before === null && days > rules.maxDaysPerYear)
      out.push({ key: `${P}freeze.issue.year`, params: { days: rules.maxDaysPerYear } });
  }
  if (rules.noticeDays > 0 && pick.from) {
    const lead = Math.round((parse(pick.from) - parse(pick.today)) / DAY_MS);
    if (lead < rules.noticeDays)
      out.push({ key: `${P}freeze.issue.notice`, params: { days: rules.noticeDays } });
  }
  return out;
}

export interface FreezeReview {
  days: number;
  /** The first day the child trains again. */
  resumesOn: string;
  /** The renewal date after the days are added (null when there is no renewal date). */
  renewsOn: string | null;
}

export function freezeReview(
  pick: { from: string; until: string },
  renewalOn: string | null,
): FreezeReview {
  const days = inclusiveDays(pick.from, pick.until);
  return {
    days,
    resumesOn: pick.until ? addDays(pick.until, 1) : "",
    renewsOn: renewalOn && days > 0 ? addDays(renewalOn, days) || null : null,
  };
}

// --- plans and prices -------------------------------------------------------------------------

export interface TermsLike {
  sessionsPerCycle?: number | null;
  sessionsPerWeek?: number | null;
  reserveOnBooking?: boolean;
  credits?: number;
  validityDays?: number;
}

/**
 * What a plan, pack or pay-as-you-go rate gives, in one sentence. The words come from the terms
 * the request sends (lead verdict Y6). A missing value is "not stated": the server's terms do not
 * say that an absent allowance means "no limit" or an absent validity "no expiry", so neither is
 * written.
 */
export function offerSentence(kind: "plan" | "pack" | "payg", terms: TermsLike | null): Sentence {
  if (kind === "pack") {
    return terms?.validityDays
      ? { key: `${P}offer.pack`, params: { credits: terms.credits ?? 0, days: terms.validityDays } }
      : { key: `${P}offer.packNotStated`, params: { credits: terms?.credits ?? 0 } };
  }
  if (kind === "payg") return { key: `${P}offer.payg` };
  if (terms?.sessionsPerCycle)
    return { key: `${P}offer.planCycle`, params: { sessions: terms.sessionsPerCycle } };
  if (terms?.sessionsPerWeek)
    return { key: `${P}offer.planWeek`, params: { sessions: terms.sessionsPerWeek } };
  return { key: `${P}offer.planNotStated` };
}

/**
 * The first price version the server already holds that starts after `from` (and not after the
 * new version's own `until`). It replaces the new price on that day, so the price does not hold
 * open-ended. Null when the server's list has none. Archived versions are ignored.
 */
export function laterVersionFrom(
  scheduled: readonly { effectiveFrom: string; archivedAt?: string | null }[],
  from: string,
  until: string,
): string | null {
  if (!from) return null;
  const days = scheduled
    .filter((v) => !v.archivedAt && v.effectiveFrom > from && (!until || v.effectiveFrom < until))
    .map((v) => v.effectiveFrom)
    .sort();
  return days[0] ?? null;
}

export type PriceDirection = "up" | "down" | "same";

/** How a scheduled price compares with today's. Null when there is no price today to compare. */
export function priceChange(
  currentMinor: number | null,
  nextMinor: number,
): { direction: PriceDirection; deltaMinor: number } | null {
  if (currentMinor === null) return null;
  const deltaMinor = nextMinor - currentMinor;
  return { direction: deltaMinor > 0 ? "up" : deltaMinor < 0 ? "down" : "same", deltaMinor };
}

// --- booking policies -------------------------------------------------------------------------

export interface PolicyLike {
  cancelWindowHours: number;
  lateCancel: string;
  noShow: string;
  excused: string;
  excusedMakeUp: boolean;
  academyCancel: string;
  holdMinutes: number;
  creditExpiryDays: number;
  parentOverride: boolean;
  extrasMode: string;
  paygUnpaid: string;
  paygMode: string;
}

/** The booking policy as sentences a parent could read. One per rule, in a fixed order. */
export function policySentences(p: PolicyLike): Sentence[] {
  return [
    p.cancelWindowHours > 0
      ? { key: `${P}policy.cancel.window`, params: { hours: p.cancelWindowHours } }
      : { key: `${P}policy.cancel.anytime` },
    { key: `${P}policy.late.${p.lateCancel}` },
    { key: `${P}policy.noShow.${p.noShow}` },
    { key: `${P}policy.excused.${p.excused}` },
    { key: `${P}policy.excusedMakeUp.${p.excusedMakeUp ? "yes" : "no"}` },
    { key: `${P}policy.academy.${p.academyCancel}` },
    // The server returns a pay-as-you-go payment on any academy cancellation, whatever the setting
    // (follow-up 65, CN-22a): said once, so no option reads as the only one that returns it.
    { key: `${P}policy.academy.payg` },
    { key: `${P}policy.hold`, params: { minutes: p.holdMinutes } },
    { key: `${P}policy.expiry`, params: { days: p.creditExpiryDays } },
    { key: `${P}policy.parent.${p.parentOverride ? "yes" : "no"}` },
    { key: `${P}policy.extras.${p.extrasMode}` },
    { key: `${P}policy.paygUnpaid.${p.paygUnpaid}` },
    { key: `${P}policy.paygMode.${p.paygMode}` },
  ];
}

/** Which rules differ between two policies (the ones a new version changes). */
export function changedPolicyFields(a: PolicyLike, b: PolicyLike): (keyof PolicyLike)[] {
  return (Object.keys(a) as (keyof PolicyLike)[]).filter((k) => a[k] !== b[k]);
}

// --- promotions -------------------------------------------------------------------------------

export interface DiscountLike {
  kind: "percent" | "fixed";
  value: number;
  currency?: string | null;
  appliesTo: readonly string[];
  code: string | null;
  validFrom: string | null;
  validUntil: string | null;
  maxRedemptions: number | null;
  redemptions?: number;
  perPayerLimit: number | null;
  minSubtotalMinor: number;
  stacksWithSibling: boolean;
  active: boolean;
  /** Weekdays a pay-as-you-go session must fall on (0 Sunday … 6 Saturday); none = any day. */
  weekdays?: readonly number[];
  /**
   * The offer limits who may use it in other ways too (programmes, places, ages, coaches, venues).
   * `null` or missing = the record did not say (never worded as "anyone").
   */
  moreRules?: boolean | null;
}

/**
 * Whether an offer's eligibility limits who may use it beyond the weekdays (X9 "more rules apply").
 * `null` when the record carries no eligibility, so the caller can tell "no limits" from "unknown".
 */
export function hasOtherEligibility(
  e:
    | {
        kinds: readonly string[];
        scopePaths: readonly string[];
        minAge: number | null;
        maxAge: number | null;
        resourceIds: readonly string[];
        coachIds: readonly string[];
      }
    | null
    | undefined,
): boolean | null {
  if (!e) return null;
  return (
    e.kinds.length > 0 ||
    e.scopePaths.length > 0 ||
    e.minAge !== null ||
    e.maxAge !== null ||
    e.resourceIds.length > 0 ||
    e.coachIds.length > 0
  );
}

export interface DiscountFormat {
  /** The amount off, already formatted (a percentage or money). */
  value: string;
  /** The things it applies to, already joined and translated. */
  targets: string;
  money: (minor: number) => string;
  date: (iso: string) => string;
  /** A weekday's name (0 Sunday … 6 Saturday); the number itself when not given. */
  weekday?: (n: number) => string;
}

/** What a promotion does, rule by rule. Nothing is added that the record does not say. */
export function discountSentences(d: DiscountLike, f: DiscountFormat): Sentence[] {
  const out: Sentence[] = [
    { key: `${P}promo.what`, params: { value: f.value, targets: f.targets } },
    d.code
      ? { key: `${P}promo.code.has`, params: { code: d.code } }
      : { key: `${P}promo.code.none` },
  ];
  if (d.validFrom && d.validUntil)
    out.push({
      key: `${P}promo.valid.both`,
      params: { from: f.date(d.validFrom), until: f.date(d.validUntil) },
    });
  else if (d.validFrom)
    out.push({ key: `${P}promo.valid.from`, params: { date: f.date(d.validFrom) } });
  else if (d.validUntil)
    out.push({ key: `${P}promo.valid.until`, params: { date: f.date(d.validUntil) } });
  else out.push({ key: `${P}promo.valid.always` });
  out.push(
    d.maxRedemptions === null
      ? { key: `${P}promo.limit.none` }
      : {
          key: `${P}promo.limit.max`,
          params: { max: d.maxRedemptions, used: d.redemptions ?? 0 },
        },
  );
  if (d.perPayerLimit !== null)
    out.push({ key: `${P}promo.perPayer`, params: { count: d.perPayerLimit } });
  if (d.minSubtotalMinor > 0)
    out.push({ key: `${P}promo.minSpend`, params: { amount: f.money(d.minSubtotalMinor) } });
  // Who may use it (lead condition X9): the weekday limit by name, and the other limits as "more
  // rules apply" rather than leaving them out. "Anyone" only when the record says there are no
  // other limits; an unknown eligibility adds no line (ACA-1073).
  if (d.weekdays?.length)
    out.push({
      key: `${P}promo.weekdays`,
      params: {
        days: [...d.weekdays]
          .sort()
          .map((n) => f.weekday?.(n) ?? String(n))
          .join(", "),
      },
    });
  if (d.moreRules === true) out.push({ key: `${P}promo.moreRules` });
  else if (d.moreRules === false) out.push({ key: `${P}promo.eligible.anyone` });
  out.push({ key: d.stacksWithSibling ? `${P}promo.stack.adds` : `${P}promo.stack.larger` });
  if (!d.active) out.push({ key: `${P}promo.off` });
  return out;
}
