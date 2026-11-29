import { InvalidInputError, type IsoDate } from "../core/ids";
import { ageOn } from "../people/people";

/*
 * The versioned price book (spec 058 §3): which price version is in effect on a date, which
 * PAYG rate / credit rule applies to a session (most specific selector wins), and whether an
 * offer is eligible for a session. Pure; the commerce pricing sub-domain stores the rows.
 */

/** A row of an append-only, effective-dated table (`price_versions`, `policy_versions`, …). */
export interface EffectiveDated {
  id: string;
  version: number;
  effectiveFrom: IsoDate;
  /** Exclusive: the version stops applying on this date. Null = open-ended. */
  effectiveUntil: IsoDate | null;
}

/**
 * The version in effect on `on`: the latest `effectiveFrom` not after `on` whose window is still
 * open, the higher `version` breaking a tie (a same-day republish). Null when none applies.
 */
export function versionInEffect<T extends EffectiveDated>(
  versions: readonly T[],
  on: IsoDate,
): T | null {
  let best: T | null = null;
  for (const v of versions) {
    if (v.effectiveFrom > on || (v.effectiveUntil !== null && on >= v.effectiveUntil)) continue;
    if (
      !best ||
      v.effectiveFrom > best.effectiveFrom ||
      (v.effectiveFrom === best.effectiveFrom && v.version > best.version)
    )
      best = v;
  }
  return best;
}

/** The facts of one session that pricing looks at — what scheduling sends with a quote. */
export interface SessionFacts {
  /** Session kind (`training`, `private`, `camp`, … — the academy's own kinds). */
  kind: string;
  /** The team's scope path (the programme). */
  scopePath: string;
  /** Venue resource ids. */
  resourceIds: readonly string[];
  /** Coach staff ids. */
  coachIds: readonly string[];
  /** The session date in the branch time zone. */
  date: IsoDate;
  /** The athlete's date of birth, for age bands; null when unknown (age-banded offers then fail). */
  athleteDob: IsoDate | null;
}

/** A PAYG-rate / credit-rule selector. A null field matches anything. */
export interface RateSelector {
  kind: string | null;
  scopePath: string | null;
  resourceId: string | null;
  coachId: string | null;
}

/** `path` is `scope` or inside its subtree (ltree-style dotted paths). */
export const inScope = (path: string, scope: string): boolean =>
  path === scope || path.startsWith(`${scope}.`);

function matches(s: RateSelector, f: SessionFacts): boolean {
  return (
    (s.kind === null || s.kind === f.kind) &&
    (s.scopePath === null || inScope(f.scopePath, s.scopePath)) &&
    (s.resourceId === null || f.resourceIds.includes(s.resourceId)) &&
    (s.coachId === null || f.coachIds.includes(s.coachId))
  );
}

/** coach > venue > programme > kind > default — a bit each, so the most specific field wins. */
const specificity = (s: RateSelector) =>
  (s.coachId !== null ? 8 : 0) +
  (s.resourceId !== null ? 4 : 0) +
  (s.scopePath !== null ? 2 : 0) +
  (s.kind !== null ? 1 : 0);

/**
 * The most specific rule matching the session: coach > venue > programme > kind > default. Ties go
 * to the deeper programme path, then the lowest id (stable).
 */
export function resolveRate<T extends { id: string; selector: RateSelector }>(
  rules: readonly T[],
  facts: SessionFacts,
): T | null {
  let best: T | null = null;
  for (const r of rules) {
    if (!matches(r.selector, facts)) continue;
    if (!best) {
      best = r;
      continue;
    }
    const d = specificity(r.selector) - specificity(best.selector);
    const depth = (r.selector.scopePath ?? "").length - (best.selector.scopePath ?? "").length;
    if (d > 0 || (d === 0 && (depth > 0 || (depth === 0 && r.id < best.id)))) best = r;
  }
  return best;
}

/** Units a session costs from a credit lot (`credit_rules`); 1 when no rule matches. */
export function creditCost(
  rules: readonly { id: string; selector: RateSelector; units: number }[],
  facts: SessionFacts,
): number {
  return resolveRate(rules, facts)?.units ?? 1;
}

/** Who and what a plan, pack or rate may be used for. An empty / null field means "any". */
export interface Eligibility {
  kinds: readonly string[];
  /** Programme / team scope paths; the session's path must be inside one of them. */
  scopePaths: readonly string[];
  /** Age band in whole years on the session date, inclusive. */
  minAge: number | null;
  maxAge: number | null;
  resourceIds: readonly string[];
  coachIds: readonly string[];
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: readonly number[];
}

export const ANY_ELIGIBILITY: Eligibility = {
  kinds: [],
  scopePaths: [],
  minAge: null,
  maxAge: null,
  resourceIds: [],
  coachIds: [],
  weekdays: [],
};

/** Whether an offer with this eligibility can fund the session. */
export function eligible(e: Eligibility, f: SessionFacts): boolean {
  if (e.kinds.length && !e.kinds.includes(f.kind)) return false;
  if (e.scopePaths.length && !e.scopePaths.some((p) => inScope(f.scopePath, p))) return false;
  if (e.resourceIds.length && !f.resourceIds.some((r) => e.resourceIds.includes(r))) return false;
  if (e.coachIds.length && !f.coachIds.some((c) => e.coachIds.includes(c))) return false;
  if (e.weekdays.length && !e.weekdays.includes(new Date(`${f.date}T00:00:00Z`).getUTCDay()))
    return false;
  if (e.minAge !== null || e.maxAge !== null) {
    if (!f.athleteDob) return false;
    const age = ageOn(f.athleteDob, new Date(`${f.date}T00:00:00Z`));
    if ((e.minAge !== null && age < e.minAge) || (e.maxAge !== null && age > e.maxAge))
      return false;
  }
  return true;
}

// ─── offer terms (spec 058 §3), checked before a price version is published ───────────────────

export type OfferKind = "plan" | "pack" | "payg";

export const OFFER_KINDS: readonly OfferKind[] = ["plan", "pack", "payg"];

/** A plan version's allowance terms. `sessionsPerCycle` is fixed, never inferred from weeks. */
export interface PlanTerms {
  allowanceMode: "fixed_cycle" | "weekly_frequency";
  /** fixed_cycle: units granted per billing cycle. */
  sessionsPerCycle: number | null;
  /** weekly_frequency: units per week of the cycle. */
  sessionsPerWeek: number | null;
  /** 0 = Sunday … 6 = Saturday; empty = any day. */
  allowedDays: number[];
  cycleAnchor: "calendar_month" | "subscription_start";
  graceDays: number;
  reserveOnBooking: boolean;
  /** Unused units carried into the next cycle; 0 = off. */
  carryoverMax: number;
}

/** A pack version's credit-lot terms. */
export interface PackTerms {
  credits: number;
  validityDays: number;
}

/** PAYG versions carry no terms: the selector lives on the rate head. */
export type OfferTerms = PlanTerms | PackTerms | Record<string, never>;

export const DEFAULT_PACK_VALIDITY_DAYS = 90;

const bad = (field: string, why: string): never => {
  throw new InvalidInputError(`${field} ${why}`);
};
const isInt = (v: unknown, min: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min;
const intOr = (o: Record<string, unknown>, k: string, min: number, dflt: number): number => {
  const v = o[k];
  if (v === undefined || v === null) return dflt;
  return isInt(v, min) ? v : bad(k, `must be a whole number ≥ ${min}`);
};
function oneOf<T extends string>(
  o: Record<string, unknown>,
  k: string,
  values: readonly T[],
  dflt?: T,
): T {
  const v = o[k] ?? dflt;
  return values.includes(v as T) ? (v as T) : bad(k, `must be one of ${values.join(", ")}`);
}
function weekdays(v: unknown, field: string): number[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every((d) => isInt(d, 0) && d <= 6))
    return bad(field, "must be weekdays 0–6");
  return [...new Set(v as number[])].sort((a, b) => a - b);
}
function idList(v: unknown, field: string): string[] {
  if (v === undefined || v === null) return [];
  if (
    !Array.isArray(v) ||
    !v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 200)
  )
    return bad(field, "must be a list of ids");
  return [...new Set(v as string[])];
}

/**
 * The stored terms of a price version for an offer kind; throws `InvalidInputError` naming the
 * first bad field. Unknown keys are dropped.
 */
export function offerTerms(kind: OfferKind, input: Record<string, unknown> = {}): OfferTerms {
  if (kind === "payg") return {};
  if (kind === "pack")
    return {
      credits: isInt(input.credits, 1)
        ? input.credits
        : bad("credits", "must be a whole number ≥ 1"),
      validityDays: intOr(input, "validityDays", 1, DEFAULT_PACK_VALIDITY_DAYS),
    };
  const allowanceMode = oneOf(input, "allowanceMode", ["fixed_cycle", "weekly_frequency"] as const);
  const per = (k: string, needed: boolean): number | null => {
    if (!needed) return null;
    const v = input[k];
    return isInt(v, 1) ? v : bad(k, `is required (≥ 1) for ${allowanceMode}`);
  };
  const reserve = input.reserveOnBooking;
  return {
    allowanceMode,
    sessionsPerCycle: per("sessionsPerCycle", allowanceMode === "fixed_cycle"),
    sessionsPerWeek: per("sessionsPerWeek", allowanceMode === "weekly_frequency"),
    allowedDays: weekdays(input.allowedDays, "allowedDays"),
    cycleAnchor: oneOf(
      input,
      "cycleAnchor",
      ["calendar_month", "subscription_start"] as const,
      "calendar_month",
    ),
    graceDays: intOr(input, "graceDays", 0, 0),
    reserveOnBooking:
      reserve === undefined || reserve === null
        ? true
        : typeof reserve === "boolean"
          ? reserve
          : bad("reserveOnBooking", "must be true or false"),
    carryoverMax: intOr(input, "carryoverMax", 0, 0),
  };
}

/** A complete `Eligibility` from partial input (missing = any); throws `InvalidInputError`. */
export function eligibilityOf(
  input: Partial<Record<keyof Eligibility, unknown>> = {},
): Eligibility {
  const age = (k: "minAge" | "maxAge"): number | null => {
    const v = input[k];
    if (v === undefined || v === null) return null;
    return isInt(v, 0) && v <= 120 ? v : bad(k, "must be a whole number of years");
  };
  const e: Eligibility = {
    kinds: idList(input.kinds, "kinds"),
    scopePaths: idList(input.scopePaths, "scopePaths"),
    minAge: age("minAge"),
    maxAge: age("maxAge"),
    resourceIds: idList(input.resourceIds, "resourceIds"),
    coachIds: idList(input.coachIds, "coachIds"),
    weekdays: weekdays(input.weekdays, "weekdays"),
  };
  if (e.minAge !== null && e.maxAge !== null && e.minAge > e.maxAge)
    bad("minAge", "must not be above maxAge");
  return e;
}

/**
 * Billing day 1 (item 8): does a plan or pack fit this child, before any session is picked? Only
 * the child-level limits count here — the programme (one of the child's team paths inside the
 * offer's scope) and the age on `today`. Session-level limits (kind, venue, coach, weekday) are
 * checked when a booking is funded.
 */
export function offerFitsChild(
  e: Eligibility,
  child: { programmePaths: readonly string[]; dateOfBirth: string | null; today: string },
): boolean {
  if (
    e.scopePaths.length &&
    !child.programmePaths.some((p) => e.scopePaths.some((s) => inScope(p, s)))
  )
    return false;
  if (e.minAge !== null || e.maxAge !== null) {
    if (!child.dateOfBirth) return false;
    const age = ageOn(child.dateOfBirth, new Date(`${child.today}T00:00:00Z`));
    if ((e.minAge !== null && age < e.minAge) || (e.maxAge !== null && age > e.maxAge))
      return false;
  }
  return true;
}
