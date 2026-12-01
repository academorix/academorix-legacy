import { localDateOf } from "@academorix/domain";

import { weekdayOf } from "./rules.function";

/*
 * The duty rota's planning rules (ACA-1340, W2): the pure half (no I/O). They answer "what is wrong
 * with this plan" as findings the rota screen can show; they never change anything. The service
 * adds the findings that need other services (a credential from safety, leave and availability
 * from this service's own eligibility check).
 *
 * Severity (CTO ruling 26 Nov, ACA-1340):
 *   - `block`: publish is refused and no reason overrides it; the plan has to change.
 *   - `warn`:  publish needs a manager's override (a reason), and the override is audited.
 * The four ruled rules take their severity from the academy's settings (`PlanRuleModes`); the
 * defaults are the ruling: a valid credential and a safeguarding lead BLOCK, a first aider and the
 * rest between shifts (default 10 h) WARN. The other findings always warn (a manager may publish over
 * them with a reason, as before the ruling): an overlap, the weekly hours, leave and availability.
 *
 * Rules here:
 *   - rest: the gap between one person's two shifts is at least `minRestHours` (an overlap is its own
 *     finding, `overlap`);
 *   - weekly hours: the hours a person is planned in one local week (Monday to Sunday, the academy's
 *     time zone) stay at or below `maxWeeklyHours`; a shift that crosses midnight counts on the day it
 *     starts;
 *   - cover: a venue-day with held shifts has someone in the role `first_aider` and someone in the
 *     role `safeguarding_lead`.
 *
 * Findings carry ids, closed words and numbers only: never a name or free text.
 *
 * Exported signatures (keep this block current):
 *   type PlanFindingKind, PlanSeverity, RuleMode
 *   interface PlanRuleModes { credential; safeguardingLead; firstAider; rest }
 *   RULED_MODES: PlanRuleModes                                      the ruling's defaults
 *   interface PlanShift { id; staffId: string | null; venueId; role; startsAt: Date; endsAt: Date }
 *   interface PlanFinding { kind; severity; staffId: string | null; shiftId: string | null; value: number | null; limit: number | null }
 *   restFindings(shifts: PlanShift[], minRestHours: number, mode?: RuleMode): PlanFinding[]
 *   weekStartOf(date: string): string                               Monday of that date's week
 *   weeklyHoursFindings(shifts: PlanShift[], maxWeeklyHours: number, timeZone: string): PlanFinding[]
 *   coverFindings(shifts: PlanShift[], timeZone: string, modes?: Pick<PlanRuleModes, "firstAider" | "safeguardingLead">): PlanFinding[]
 *   planFindings(input): PlanFinding[]                              all of the above, sorted
 *   publishReadiness(findings, credentialsChecked, credentialMode): PublishReadiness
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

/** What a ruled rule does at publish: refuse outright, or ask for a manager's audited override. */
export type RuleMode = PlanSeverity;

/** The severity of each rule the CTO ruling names, as the academy's settings set them. */
export interface PlanRuleModes {
  /** A person on a shift whose credential safety won't clear (`workforce.rota.credentialRule`). */
  credential: RuleMode;
  /** A venue-day with nobody as safeguarding lead (`workforce.rota.safeguardingLeadRule`). */
  safeguardingLead: RuleMode;
  /** A venue-day with nobody as first aider (`workforce.rota.firstAiderRule`). */
  firstAider: RuleMode;
  /** Less rest between two shifts than `minRestHours` (`workforce.rota.restRule`). */
  rest: RuleMode;
}

/** The ruling's defaults (CTO, 26 Nov): credential and safeguarding lead block; first aider and rest warn. */
export const RULED_MODES: Readonly<PlanRuleModes> = {
  credential: "block",
  safeguardingLead: "block",
  firstAider: "warn",
  rest: "warn",
};

/** The roles the cover rule looks for on each venue-day. */
export const COVER_ROLES = {
  firstAider: "first_aider",
  safeguardingLead: "safeguarding_lead",
} as const;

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

/**
 * Rest between consecutive shifts of one person (severity `mode`, the ruling's `warn` by default),
 * and any overlap (always a warning a manager overrides). Reported on the LATER shift.
 */
export function restFindings(
  shifts: readonly PlanShift[],
  minRestHours: number,
  mode: RuleMode = RULED_MODES.rest,
): PlanFinding[] {
  const out: PlanFinding[] = [];
  for (const [staffId, list] of byStaff(shifts))
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]!;
      const next = list[i]!;
      const gap = next.startsAt.getTime() - prev.endsAt.getTime();
      if (gap < 0)
        out.push({
          kind: "overlap",
          severity: "warn",
          staffId,
          shiftId: next.id,
          value: null,
          limit: null,
        });
      else if (gap < minRestHours * HOUR)
        out.push({
          kind: "rest_too_short",
          severity: mode,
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

/**
 * Hours planned per person per local week above the limit; reported on the shift that crosses it.
 * Always a warning a manager overrides with a reason.
 */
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
            severity: "warn",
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

/**
 * A venue-day with held shifts and nobody in a cover role, reported on the day's first shift. The
 * safeguarding lead blocks and the first aider warns by default (the ruling); the settings decide.
 */
export function coverFindings(
  shifts: readonly PlanShift[],
  timeZone: string,
  modes: Pick<PlanRuleModes, "firstAider" | "safeguardingLead"> = RULED_MODES,
): PlanFinding[] {
  const days = new Map<string, PlanShift[]>();
  for (const s of shifts) {
    if (s.staffId === null) continue;
    const key = `${s.venueId}|${localDateOf(s.startsAt, timeZone)}`;
    days.set(key, [...(days.get(key) ?? []), s]);
  }
  const out: PlanFinding[] = [];
  for (const list of days.values()) {
    const first = [...list].sort(
      (a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id),
    )[0]!;
    if (!list.some((s) => s.role === COVER_ROLES.firstAider))
      out.push({
        kind: "no_first_aider",
        severity: modes.firstAider,
        staffId: null,
        shiftId: first.id,
        value: null,
        limit: null,
      });
    if (!list.some((s) => s.role === COVER_ROLES.safeguardingLead))
      out.push({
        kind: "no_safeguarding_lead",
        severity: modes.safeguardingLead,
        staffId: null,
        shiftId: first.id,
        value: null,
        limit: null,
      });
  }
  return out;
}

const SEVERITY_RANK: Readonly<Record<PlanSeverity, number>> = { block: 0, warn: 1 };

/** Blocks first, then by shift and kind (a stable order for the screen). */
export const byFindingOrder = (a: PlanFinding, b: PlanFinding): number =>
  SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
  (a.shiftId ?? "").localeCompare(b.shiftId ?? "") ||
  a.kind.localeCompare(b.kind);

/** All the pure findings together, blocks first, then by shift and kind. */
export function planFindings(input: {
  shifts: readonly PlanShift[];
  minRestHours: number;
  maxWeeklyHours: number;
  timeZone: string;
  modes?: PlanRuleModes;
}): PlanFinding[] {
  const modes = input.modes ?? RULED_MODES;
  return [
    ...restFindings(input.shifts, input.minRestHours, modes.rest),
    ...weeklyHoursFindings(input.shifts, input.maxWeeklyHours, input.timeZone),
    ...coverFindings(input.shifts, input.timeZone, modes),
  ].sort(byFindingOrder);
}

/**
 * Whether a period can be published:
 *   - `blocked`: a BLOCK finding is there, or safety could not be asked while the credential rule
 *     blocks (an unchecked credential is never published past a block); no reason overrides it;
 *   - `needs_override`: only warnings (or an unchecked credential under a warning rule); a manager
 *     publishes with a reason and the override is audited;
 *   - `ready`: nothing found.
 * `overridable` lists the distinct warning kinds a reason would override (closed words, sorted),
 * with `credential_unchecked` when that is one of them.
 */
export type PublishReadiness = "ready" | "needs_override" | "blocked";

export function publishReadiness(
  findings: readonly PlanFinding[],
  credentialsChecked: boolean,
  credentialMode: RuleMode,
): { readiness: PublishReadiness; overridable: string[] } {
  const overridable = [
    ...new Set([
      ...findings.filter((f) => f.severity === "warn").map((f) => f.kind as string),
      ...(credentialsChecked ? [] : ["credential_unchecked"]),
    ]),
  ].sort();
  const blocked =
    findings.some((f) => f.severity === "block") ||
    (!credentialsChecked && credentialMode === "block");
  if (blocked) return { readiness: "blocked", overridable };
  return { readiness: overridable.length > 0 ? "needs_override" : "ready", overridable };
}
