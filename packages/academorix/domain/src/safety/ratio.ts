/**
 * Ratio guard: a minimum staff-to-athlete ratio per age group (e.g. 1:8 for
 * under 8s). A session below ratio is flagged and blocked from starting.
 *
 * Consumed by scheduling through `checkRatio(session, staffCount, athletes, rules)`.
 */
import type { Id, IsoDate } from "../core/ids";
import { ageOn } from "../people/people";
import type { RatioGuard } from "../scheduling/conflicts";
import { parseAgeGroup } from "../scheduling/seasons";

export interface RatioRule {
  id: string; // rto_…
  /** Label shown in settings, e.g. "Under 8". */
  label: string;
  /** Applies to athletes younger than this age (exclusive upper bound). null = everyone older. */
  underAge: number | null;
  /** At most this many athletes per member of staff. */
  athletesPerStaff: number;
  /** Never fewer than this many staff, however small the group (two-adult rule). */
  minStaff: number;
}

export const DEFAULT_RATIO_RULES: readonly RatioRule[] = [
  { id: "rto_u8", label: "Under 8", underAge: 8, athletesPerStaff: 8, minStaff: 2 },
  { id: "rto_u12", label: "8–11", underAge: 12, athletesPerStaff: 10, minStaff: 1 },
  { id: "rto_u16", label: "12–15", underAge: 16, athletesPerStaff: 12, minStaff: 1 },
  { id: "rto_open", label: "16+", underAge: null, athletesPerStaff: 16, minStaff: 1 },
];

export function validateRatioRules(rules: readonly RatioRule[]): string | null {
  if (rules.length === 0) return "Add at least one ratio rule";
  const bounded = rules.filter((r) => r.underAge !== null);
  if (rules.length - bounded.length !== 1)
    return "Exactly one rule must cover the oldest athletes (no upper age)";
  const ages = bounded.map((r) => r.underAge!);
  if (new Set(ages).size !== ages.length) return "Two rules cover the same age";
  for (const r of rules) {
    if (!Number.isInteger(r.athletesPerStaff) || r.athletesPerStaff < 1 || r.athletesPerStaff > 40)
      return `${r.label}: athletes per staff must be 1–40`;
    if (!Number.isInteger(r.minStaff) || r.minStaff < 1 || r.minStaff > 5)
      return `${r.label}: minimum staff must be 1–5`;
    if (r.underAge !== null && (r.underAge < 3 || r.underAge > 21))
      return `${r.label}: age must be 3–21`;
  }
  return null;
}

/** The rule for an age: the smallest `underAge` above it, else the open rule. */
export function ratioRuleForAge(age: number, rules: readonly RatioRule[]): RatioRule | null {
  const bounded = rules
    .filter((r) => r.underAge !== null && age < r.underAge)
    .sort((a, b) => a.underAge! - b.underAge!);
  return bounded[0] ?? rules.find((r) => r.underAge === null) ?? null;
}

export interface RatioSession {
  /** e.g. "U10". Used when individual ages aren't known. */
  ageGroup?: string | null;
  startsAt?: string;
}

export interface RatioAthlete {
  dateOfBirth: IsoDate;
}

export interface RatioCheck {
  ok: boolean;
  /** Below ratio sessions can't be started. */
  blocksStart: boolean;
  rule: RatioRule | null;
  staffCount: number;
  athleteCount: number;
  requiredStaff: number;
  shortBy: number;
  /** "1:8" */
  ratioLabel: string;
  message: string;
}

/**
 * Checks a session. With individual athletes, the youngest athlete's rule
 * applies (the strictest); with only a count, the session's age group does.
 */
export function checkRatio(
  session: RatioSession,
  staffCount: number,
  athletes: number | readonly RatioAthlete[],
  rules: readonly RatioRule[] = DEFAULT_RATIO_RULES,
): RatioCheck {
  const on = session.startsAt ? new Date(session.startsAt) : new Date();
  let rule: RatioRule | null;
  let athleteCount: number;
  if (typeof athletes === "number") {
    athleteCount = athletes;
    const under = session.ageGroup ? parseAgeGroup(session.ageGroup) : null;
    // "U10" = under 10, so the oldest athlete is 9.
    rule =
      under === null
        ? (rules.find((r) => r.underAge === null) ?? null)
        : ratioRuleForAge(under - 1, rules);
  } else {
    athleteCount = athletes.length;
    const youngest = athletes.reduce<number | null>((min, a) => {
      const age = ageOn(a.dateOfBirth, on);
      return min === null || age < min ? age : min;
    }, null);
    rule = youngest === null ? null : ratioRuleForAge(youngest, rules);
  }
  if (!rule || athleteCount === 0)
    return {
      ok: true,
      blocksStart: false,
      rule,
      staffCount,
      athleteCount,
      requiredStaff: 0,
      shortBy: 0,
      ratioLabel: rule ? `1:${rule.athletesPerStaff}` : "—",
      message: athleteCount === 0 ? "No athletes yet" : "No ratio rule applies",
    };
  const requiredStaff = Math.max(rule.minStaff, Math.ceil(athleteCount / rule.athletesPerStaff));
  const shortBy = Math.max(0, requiredStaff - staffCount);
  const ok = shortBy === 0;
  return {
    ok,
    blocksStart: !ok,
    rule,
    staffCount,
    athleteCount,
    requiredStaff,
    shortBy,
    ratioLabel: `1:${rule.athletesPerStaff}`,
    message: ok
      ? `In ratio — ${staffCount} staff for ${athleteCount} athletes (${rule.label}, 1:${rule.athletesPerStaff})`
      : `Below ratio — needs ${requiredStaff} staff for ${athleteCount} athletes, has ${staffCount}. Can't start.`,
  };
}

// --- scheduling adapter ---------------------------------------------------------------------

export interface SafetyRatioGuardOptions {
  /** The tenant's current ratio rules (read on every check, so a settings save applies at once). */
  rules: () => readonly RatioRule[];
  /** The team's age group ("U10"), used when individual athletes aren't known. */
  ageGroupOf: (teamId: Id<"team">) => string | null;
  /** The team's athletes with birth dates — the youngest one's rule applies (strictest). */
  athletesOf?: (teamId: Id<"team">) => readonly RatioAthlete[];
}

/**
 * Safety's `RatioRule`s as scheduling's {@link RatioGuard}: scheduling asks the question
 * (athletes, coaches, team), safety answers with its rules through {@link checkRatio}.
 * No coach at all for athletes blocks the slot; below ratio warns (the session can still be
 * planned — staff may be added — but it can't be started until it's in ratio).
 */
export function safetyRatioGuard(opts: SafetyRatioGuardOptions): RatioGuard {
  return {
    evaluate({ teamId, athleteCount, coachCount }) {
      if (athleteCount === 0) return null;
      if (coachCount === 0)
        return { severity: "block", message: "A session with athletes needs at least one coach" };
      const athletes = opts.athletesOf?.(teamId);
      const r = checkRatio(
        { ageGroup: opts.ageGroupOf(teamId) },
        coachCount,
        athletes && athletes.length === athleteCount ? athletes : athleteCount,
        opts.rules(),
      );
      if (r.ok || !r.rule) return null;
      return {
        severity: "warn",
        message: `Below ratio (${r.rule.label}, ${r.ratioLabel}${r.rule.minStaff > 1 ? `, at least ${r.rule.minStaff} staff` : ""}) — ${athleteCount} athletes need ${r.requiredStaff} coaches, ${coachCount} assigned`,
      };
    },
  };
}
