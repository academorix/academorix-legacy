/*
 * R1-63 — the plain-words model for promotions: it turns what the server returned into sentence
 * keys + parameters (the screens translate them). Pure. It never invents a number or a rule: every
 * figure and limit in a sentence comes from the record it was given, and what the record does not
 * say is left out rather than worded as "anyone" (CN-18b, ACA-1073).
 */

export type SentenceParams = Record<string, string | number>;
export interface Sentence {
  key: string;
  params?: SentenceParams;
}

const P = "console.finance.r163.";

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
