/**
 * Retention and churn from enrolment history (append-only, §9.1). An athlete is
 * "active" in a month when any enrolment covers its last day. A transfer closes one
 * enrolment and opens another, so it is never churn; leaving is the last enrolment
 * ending for any other reason.
 */
import type { IsoDate } from "../core/ids";
import type { Enrollment } from "../people/people";
import { monthsBetween } from "./money";

type EnrollmentSpan = Pick<Enrollment, "athleteId" | "startedOn" | "endedOn" | "endReason">;

const lastDay = (month: string): IsoDate => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** A season break up to this long, followed by a new enrolment, is a rollover. */
export const ROLLOVER_GAP_DAYS = 75;

const daysBetween = (a: IsoDate, b: IsoDate) =>
  (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

const activeOn = (spans: readonly EnrollmentSpan[], day: IsoDate) =>
  spans.some((e) => e.startedOn <= day && (e.endedOn === null || e.endedOn > day));

export interface RetentionCohort {
  /** `YYYY-MM` the athlete first joined, or "earlier" for everyone who joined before the range. */
  cohort: string;
  size: number;
  /** Share still active at the end of each month since joining (index 0 = the joining month). */
  retained: readonly (number | null)[];
}

export interface ChurnMonth {
  month: string;
  activeAtStart: number;
  joined: number;
  left: number;
  /** left / activeAtStart. */
  churnRate: number | null;
}

export interface RetentionReport {
  months: readonly string[];
  cohorts: readonly RetentionCohort[];
  churn: readonly ChurnMonth[];
  /** Of those active at the start of the range, the share still active at the end. */
  retainedOverRange: number | null;
}

export function retentionReport(
  enrollments: readonly EnrollmentSpan[],
  range: { from: IsoDate; to: IsoDate },
): RetentionReport {
  const months = monthsBetween(range.from, range.to);
  const byAthlete = new Map<string, EnrollmentSpan[]>();
  for (const e of enrollments) {
    const xs = byAthlete.get(e.athleteId) ?? [];
    xs.push(e);
    byAthlete.set(e.athleteId, xs);
  }
  const firstMonth = months[0]!;
  const cohortOf = (spans: EnrollmentSpan[]) => {
    const first = spans
      .map((s) => s.startedOn)
      .sort()[0]!
      .slice(0, 7);
    return first < firstMonth ? "earlier" : first;
  };

  const groups = new Map<string, EnrollmentSpan[][]>();
  for (const spans of byAthlete.values()) {
    const c = cohortOf(spans);
    if (c !== "earlier" && c > months[months.length - 1]!) continue;
    const xs = groups.get(c) ?? [];
    xs.push(spans);
    groups.set(c, xs);
  }
  const cohortKeys = [...groups.keys()].sort((a, b) =>
    a === "earlier" ? -1 : b === "earlier" ? 1 : a.localeCompare(b),
  );
  const cohorts: RetentionCohort[] = cohortKeys.map((c) => {
    const athletes = groups.get(c)!;
    const startIdx = c === "earlier" ? 0 : months.indexOf(c);
    // "earlier" is sized by who was still active when the range opened.
    const base =
      c === "earlier" ? athletes.filter((s) => activeOn(s, `${firstMonth}-01`)) : athletes;
    const retained = months
      .slice(startIdx)
      .map((m) =>
        base.length ? base.filter((s) => activeOn(s, lastDay(m))).length / base.length : null,
      );
    return { cohort: c, size: base.length, retained };
  });

  const churn: ChurnMonth[] = months.map((m) => {
    const start = `${m}-01`;
    const end = lastDay(m);
    let activeAtStart = 0;
    let joined = 0;
    let left = 0;
    for (const spans of byAthlete.values()) {
      const wasActive = activeOn(spans, start);
      if (wasActive) activeAtStart++;
      const first = spans.map((s) => s.startedOn).sort()[0]!;
      if (first >= start && first <= end) joined++;
      if (wasActive && !activeOn(spans, end)) {
        const last = [...spans]
          .filter((s) => s.endedOn !== null && s.endedOn <= end)
          .sort((a, b) => b.endedOn!.localeCompare(a.endedOn!))[0];
        // A season ending with a re-enrolment within the break is a rollover, not churn.
        const rolledOver =
          last?.endReason === "season_end" &&
          spans.some(
            (s) =>
              s.startedOn >= last.endedOn! &&
              daysBetween(last.endedOn!, s.startedOn) <= ROLLOVER_GAP_DAYS,
          );
        if (last && last.endReason !== "transfer" && !rolledOver) left++;
      }
    }
    return {
      month: m,
      activeAtStart,
      joined,
      left,
      churnRate: activeAtStart ? left / activeAtStart : null,
    };
  });

  const startDay = `${firstMonth}-01`;
  const endDay = lastDay(months[months.length - 1]!);
  const starters = [...byAthlete.values()].filter((s) => activeOn(s, startDay));
  return {
    months,
    cohorts,
    churn,
    retainedOverRange: starters.length
      ? starters.filter((s) => activeOn(s, endDay)).length / starters.length
      : null,
  };
}
