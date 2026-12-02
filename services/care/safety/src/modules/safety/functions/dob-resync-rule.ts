/**
 * @file dob-resync-rule.ts
 * @description The pure half of safety's one-off birth date resync (ACA-2584 f2, CTO "make the
 * block temporary"). Since an unknown birth date fails closed (f1: no guardian decides for that
 * athlete, the family consent records no row, video analysis, AI and wearables stay off), every
 * athlete copy here whose birth date is EMPTY is filled once from people, which owns the date.
 * This file decides what a run fills and what its audit line says; `dob-resync.ts` reads and writes.
 *
 * Purpose: an athlete whose copy was created without a birth date (a roster that carried none)
 * gets their features back as soon as people knows the date, without waiting for the next
 * `people.athlete-updated`.
 * Boundary: pure (no I/O, no Encore import), so it runs as a plain unit test. Only an empty copy is
 * filled; a set value (readable or not) is never replaced. Ids and counts only: no birth date in a
 * log or an audit line, ever.
 * Runtime: any (imported by dob-resync.ts).
 * Governing contract: Linear ACA-2584 (CTO rulings 1 Dec 2026, f2).
 */
import type { AuditInput } from "../../../../../../platform/service-kit/audit";

/** The resync's name: the audit target id and the system actor's label. */
export const DOB_RESYNC = "safety-athlete-dob-resync";

/** The audit action one real run records when it filled at least one copy (ids and counts only). */
export const DOB_RESYNCED = "consistency.athlete_birth_dates_resynced";

/**
 * A birth date as `YYYY-MM-DD` when it is a real calendar day, else null.
 *
 * @param value - people's stored value (text, possibly with a time part after the day).
 * @returns the day, or null for anything missing, malformed or impossible (2015-13-45, 2015-02-30).
 */
export function readableBirthDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const day = value.trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
    ? day
    : null;
}

/** What one academy's run will do. */
export interface DobResyncPlan {
  /** Athlete copies to fill, each with people's readable birth date. */
  fill: { athleteId: string; dateOfBirth: string }[];
  /** Copies left empty: people has no readable birth date for them, or no longer knows them. */
  leftEmpty: number;
}

/**
 * Plan one academy's resync (pure).
 *
 * @param emptyIds - the athletes whose copy here has an empty birth date (archived ones aside).
 * @param fromPeople - people's birth date per athlete id (any athlete people knows).
 * @returns which copies to fill and how many stay empty.
 */
export function planDobResync(
  emptyIds: readonly string[],
  fromPeople: ReadonlyMap<string, unknown>,
): DobResyncPlan {
  const plan: DobResyncPlan = { fill: [], leftEmpty: 0 };
  for (const athleteId of emptyIds) {
    const dateOfBirth = readableBirthDate(fromPeople.get(athleteId));
    if (dateOfBirth) plan.fill.push({ athleteId, dateOfBirth });
    else plan.leftEmpty += 1;
  }
  return plan;
}

/** One academy's result (a dry run reports what a real run would fill). */
export interface DobResyncCounts {
  /** Athlete copies (archived aside) whose birth date was empty when the run started. */
  empty: number;
  /** Copies filled from people (dry run: that would be filled). */
  filled: number;
  /** Copies left empty: people has no readable birth date for them, or no longer knows them. */
  leftEmpty: number;
}

/**
 * The audit line one real run records in an academy (pure). Counts only: no athlete id, no name and
 * never a birth date. The target is the resync itself.
 *
 * @param counts - the run's counts in the academy.
 * @returns the system audit input.
 */
export function dobResyncAudit(counts: DobResyncCounts): AuditInput {
  return {
    action: DOB_RESYNCED,
    scopePath: "",
    target: { type: "consistency_check", id: DOB_RESYNC, label: null },
    changes: [
      { field: "filled", after: counts.filled, class: "internal" },
      { field: "left_empty", after: counts.leftEmpty, class: "internal" },
    ],
    reason: "Athlete birth dates missing here were filled from people (ACA-2584)",
  };
}
