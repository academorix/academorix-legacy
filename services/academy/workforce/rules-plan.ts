import { localDateOf } from "@academorix/domain";

import { weekdayOf } from "./rules";

/*
 * The duty rota's planning rules (ACA-1340, W2): the pure half (no I/O). They answer "what is wrong
 * with this plan" as findings the rota screen can show; they never change anything. The service
 * adds the findings that need other services (a credential from safety, leave and availability
 * from this service's own eligibility check).
 *
 * Rules here:
 *   - rest: the gap between one person's two shifts is at least `minRestHours` (an overlap is its own
 *     finding, `overlap`);
 *   - weekly hours: the hours a person is planned in one local week (Monday to Sunday, the academy's
 *     time zone) stay at or below `maxWeeklyHours`; a shift that crosses midnight counts on the day it
 *     starts;
 *   - cover: a venue-day with shifts but nobody in the role `first_aider` / `safeguarding_lead` is a
 *     WARNING only (this service does not know the hours children are present).
 *
 * Findings carry ids, closed words and numbers only: never a name or free text.
 *
 * Exported signatures (keep this block current):
 *   type PlanFindingKind, PlanSeverity
 *   interface PlanShift { id; staffId: string | null; venueId; role; startsAt: Date; endsAt: Date }
 *   interface PlanFinding { kind; severity; staffId: string | null; shiftId: string | null; value: number | null; limit: number | null }
 *   restFindings(shifts: PlanShift[], minRestHours: number): PlanFinding[]
 *   weekStartOf(date: string): string                               Monday of that date's week
 *   weeklyHoursFindings(shifts: PlanShift[], maxWeeklyHours: number, timeZone: string): PlanFinding[]
 *   coverFindings(shifts: PlanShift[], timeZone: string): PlanFinding[]
 *   planFindings(input): PlanFinding[]                              all of the above, sorted
 */

export type PlanFindingKind =
  | "rest_too_short"
  | "overlap"
  | "weekly_hours_exceeded"
  | "credential_missing"
  | "credential_expired"
  | "leave_clash"
  | "unavailable"
  | "no_first_aider"
  | "no_safeguarding_lead";

export type PlanSeverity = "block" | "warn";

export interface PlanShift {
  id: string;
  /** Null for an open shift (nobody holds it yet). */
  staffId: string | null;
  venueId: string;
  role: string;
  startsAt: Date;
  endsAt: Date;
}

export interface PlanFinding {
  kind: PlanFindingKind;
  severity: PlanSeverity;
  staffId: string | null;
  shiftId: string | null;
  /** The measured number (hours of rest, hours in the week), or null. */
  value: number | null;
  /** The limit it was measured against, or null. */
  limit: number | null;
}

const HOUR = 3_600_000;
const round1 = (n: number): number => Math.round(n * 10) / 10;

const held = (shifts: readonly PlanShift[]): (PlanShift & { staffId: string })[] =>
  shifts.filter((s): s is PlanShift & { staffId: string } => s.staffId !== null);

const byStaff = (shifts: readonly PlanShift[]): Map<string, PlanShift[]> => {
  const out = new Map<string, PlanShift[]>();
  for (const s of held(shifts)) out.set(s.staffId, [...(out.get(s.staffId) ?? []), s]);
  for (const list of out.values())
    list.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id));
  return out;
};

/** Rest between consecutive shifts of one person, and any overlap. Reported on the LATER shift. */
export function restFindings(shifts: readonly PlanShift[], minRestHours: number): PlanFinding[] {
  const out: PlanFinding[] = [];
  for (const [staffId, list] of byStaff(shifts))
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]!;
      const next = list[i]!;
      const gap = next.startsAt.getTime() - prev.endsAt.getTime();
      if (gap < 0)
        out.push({
          kind: "overlap",
          severity: "block",
          staffId,
          shiftId: next.id,
          value: null,
          limit: null,
        });
      else if (gap < minRestHours * HOUR)
        out.push({
          kind: "rest_too_short",
          severity: "block",
          staffId,
          shiftId: next.id,
          value: round1(gap / HOUR),
          limit: minRestHours,
        });
    }
  return out;
}

/** The Monday (YYYY-MM-DD) of the local week a plain date falls in. */
export function weekStartOf(date: string): string {
  const back = (weekdayOf(date) + 6) % 7; // Monday = 0
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Hours planned per person per local week above the limit; reported on the shift that crosses it. */
export function weeklyHoursFindings(
  shifts: readonly PlanShift[],
  maxWeeklyHours: number,
  timeZone: string,
): PlanFinding[] {
  const out: PlanFinding[] = [];
  for (const [staffId, list] of byStaff(shifts)) {
    const weeks = new Map<string, PlanShift[]>();
    for (const s of list) {
      const wk = weekStartOf(localDateOf(s.startsAt, timeZone));
      weeks.set(wk, [...(weeks.get(wk) ?? []), s]);
    }
    for (const inWeek of weeks.values()) {
      let hours = 0;
      for (const s of inWeek) {
        hours += (s.endsAt.getTime() - s.startsAt.getTime()) / HOUR;
        if (hours > maxWeeklyHours)
          out.push({
            kind: "weekly_hours_exceeded",
            severity: "block",
            staffId,
            shiftId: s.id,
            value: round1(hours),
            limit: maxWeeklyHours,
          });
      }
    }
  }
  return out;
}

/** A venue-day with shifts and nobody in a cover role: a warning, never a block. */
export function coverFindings(shifts: readonly PlanShift[], timeZone: string): PlanFinding[] {
  const days = new Map<string, PlanShift[]>();
  for (const s of shifts) {
    if (s.staffId === null) continue;
    const key = `${s.venueId}|${localDateOf(s.startsAt, timeZone)}`;
    days.set(key, [...(days.get(key) ?? []), s]);
  }
  const out: PlanFinding[] = [];
  for (const list of days.values()) {
    const first = [...list].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0]!;
    if (!list.some((s) => s.role === "first_aider"))
      out.push({
        kind: "no_first_aider",
        severity: "warn",
        staffId: null,
        shiftId: first.id,
        value: null,
        limit: null,
      });
    if (!list.some((s) => s.role === "safeguarding_lead"))
      out.push({
        kind: "no_safeguarding_lead",
        severity: "warn",
        staffId: null,
        shiftId: first.id,
        value: null,
        limit: null,
      });
  }
  return out;
}

const SEVERITY_RANK: Readonly<Record<PlanSeverity, number>> = { block: 0, warn: 1 };

/** All the pure findings together, blocks first, then by shift and kind (a stable order for the screen). */
export function planFindings(input: {
  shifts: readonly PlanShift[];
  minRestHours: number;
  maxWeeklyHours: number;
  timeZone: string;
}): PlanFinding[] {
  return [
    ...restFindings(input.shifts, input.minRestHours),
    ...weeklyHoursFindings(input.shifts, input.maxWeeklyHours, input.timeZone),
    ...coverFindings(input.shifts, input.timeZone),
  ].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      (a.shiftId ?? "").localeCompare(b.shiftId ?? "") ||
      a.kind.localeCompare(b.kind),
  );
}
