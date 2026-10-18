import type { IsoDate } from "../ids";
import { ageOn } from "../people";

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
