import type {
  WorkforceOpenShift,
  WorkforcePlanCheck,
  WorkforcePlanFinding,
  WorkforcePlanFindingKind,
  WorkforcePlanSeverity,
  WorkforceRotaCredential,
  WorkforceRotaSlotInput,
  WorkforceShift,
} from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * The duty rota planner's pure half (ACA-2485): no React, no I/O, so every rule here has a unit
 * test (rota-model.test.ts). The server decides every answer that matters (the findings, whether a
 * period may be published, who may be put on a shift); this file only arranges what it answered
 * for the screen and checks a form before it is sent, with the same limits the service checks.
 *
 *   weekDays(from, count)            the local dates of the planner's columns
 *   weekdayOf(date)                  0 (Sunday) to 6 for a local date
 *   buildRotaGrid(shifts, days, dayOf)   one row per person on a shift, then the open shifts
 *   rotaCounts(shifts)               shifts, open, drafts and filled for the KPI strip
 *   findingsByShift(findings)        a shift's findings, worst first
 *   worstSeverity(findings)          block, warn or null
 *   publishGate(check, drafts, reason)   whether Publish may be pressed, and why not
 *   minutesToClock / clockToMinutes  local minutes of the day and "HH:MM"
 *   slotProblems(slot)               what is wrong with a template slot before it is sent
 *   roleChoice(role) / roleOf(choice, other)   the cover role words the plan check looks for
 */

/** The cover roles the plan check looks for on each venue-day (services/workforce/workforce rules-plan.ts). */
export type CoverRole = "first_aider" | "safeguarding_lead";
export const COVER_ROLES: readonly CoverRole[] = ["first_aider", "safeguarding_lead"];
/** The role picker's choices: a cover role, or the academy's own word. */
export type RoleChoice = CoverRole | "other";

/** The service's limits, repeated so a form says what is wrong before it is sent. */
export const ROLE_MAX = 60;
export const TEMPLATE_NAME_MAX = 80;
export const TEMPLATE_SLOTS_MAX = 100;
export const SLOT_STAFF_MAX = 20;
export const PERIOD_MAX_DAYS = 92;
export const REASON_MIN = 10;
export const REASON_MAX = 500;
export const NOTE_MAX = 500;

export const CREDENTIALS: readonly WorkforceRotaCredential[] = [
  "background_check",
  "licence",
  "first_aid",
  "safeguarding_training",
];

export const CREDENTIAL_LABEL: Record<WorkforceRotaCredential, AcademorixMessageKey> = {
  background_check: "console.care.safety.kit.credentialKind.background_check",
  licence: "console.care.safety.kit.credentialKind.licence",
  first_aid: "console.care.safety.kit.credentialKind.first_aid",
  safeguarding_training: "console.care.safety.kit.credentialKind.safeguarding_training",
};

/** Weekday names by number, Sunday first (the template's own numbering). */
export const WEEKDAY_LABEL: readonly AcademorixMessageKey[] = [
  "console.workforce.weekday.0",
  "console.workforce.weekday.1",
  "console.workforce.weekday.2",
  "console.workforce.weekday.3",
  "console.workforce.weekday.4",
  "console.workforce.weekday.5",
  "console.workforce.weekday.6",
];

/** One line per finding kind: what is wrong, in words the manager can act on. */
export const FINDING_TEXT: Record<WorkforcePlanFindingKind, AcademorixMessageKey> = {
  rest_too_short: "console.workforce.plan.finding.rest_too_short",
  overlap: "console.workforce.plan.finding.overlap",
  weekly_hours_exceeded: "console.workforce.plan.finding.weekly_hours_exceeded",
  credential_missing: "console.workforce.plan.finding.credential_missing",
  credential_expired: "console.workforce.plan.finding.credential_expired",
  leave_clash: "console.workforce.plan.finding.leave_clash",
  unavailable: "console.workforce.plan.finding.unavailable",
  no_first_aider: "console.workforce.plan.finding.no_first_aider",
  no_safeguarding_lead: "console.workforce.plan.finding.no_safeguarding_lead",
};

/** The words for an overridable kind (the plan check's `overridable`, closed words). */
export const OVERRIDE_TEXT: Record<string, AcademorixMessageKey> = {
  rest_too_short: "console.workforce.plan.kind.rest_too_short",
  overlap: "console.workforce.plan.kind.overlap",
  weekly_hours_exceeded: "console.workforce.plan.kind.weekly_hours_exceeded",
  credential_missing: "console.workforce.plan.kind.credential_missing",
  credential_expired: "console.workforce.plan.kind.credential_expired",
  leave_clash: "console.workforce.plan.kind.leave_clash",
  unavailable: "console.workforce.plan.kind.unavailable",
  no_first_aider: "console.workforce.plan.kind.no_first_aider",
  no_safeguarding_lead: "console.workforce.plan.kind.no_safeguarding_lead",
  credential_unchecked: "console.workforce.plan.kind.credential_unchecked",
};

// --- dates --------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A local date moved by whole days (YYYY-MM-DD in and out). */
export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The `count` local dates from `from`, in order. */
export function weekDays(from: string, count = 7): string[] {
  return Array.from({ length: count }, (_, i) => shiftDate(from, i));
}

/** 0 (Sunday) to 6 for a local date. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** Days from `from` to `to`, both included; 0 when `to` is before `from` or a date is malformed. */
export function daysInPeriod(from: string, to: string): number {
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) return 0;
  const n = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
  return n < 0 ? 0 : n + 1;
}

/** A period the service takes: two dates, `to` not before `from`, at most 92 days. */
export function periodOk(from: string, to: string): boolean {
  const n = daysInPeriod(from, to);
  return n >= 1 && n <= PERIOD_MAX_DAYS;
}

// --- the grid -----------------------------------------------------------------------------------

export interface RotaRow {
  staffId: string;
  /** Local date → the person's shifts that day, in time order. */
  cells: ReadonlyMap<string, WorkforceShift[]>;
  shifts: number;
  /** Planned minutes of the person's live shifts in the columns. */
  minutes: number;
}

export interface RotaGrid {
  rows: RotaRow[];
  /** Local date → shifts nobody holds (open, or cancelled with nobody on them), in time order. */
  open: ReadonlyMap<string, WorkforceShift[]>;
  openCount: number;
}

/** Whoever holds the shift now (a live assignment), or null. */
export function holderOf(shift: Pick<WorkforceShift, "assignments">): string | null {
  return shift.assignments.find((a) => a.status !== "released" && a.staffId)?.staffId ?? null;
}

const byStart = (a: WorkforceShift, b: WorkforceShift) =>
  a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id);

const minutesOf = (s: Pick<WorkforceShift, "startsAt" | "endsAt">) =>
  Math.max(0, Math.round((Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 60_000));

/**
 * One row per person holding a shift in the columns (ordered by `nameOf`, then id), each cell the
 * person's shifts that day; shifts nobody holds go to the open row. Shifts outside the columns are
 * left out. `dayOf` turns an instant into the academy's local date.
 */
export function buildRotaGrid(
  shifts: readonly WorkforceShift[],
  days: readonly string[],
  dayOf: (iso: string) => string,
  nameOf: (staffId: string) => string = (id) => id,
): RotaGrid {
  const inView = new Set(days);
  const people = new Map<string, Map<string, WorkforceShift[]>>();
  const minutes = new Map<string, number>();
  const counts = new Map<string, number>();
  const open = new Map<string, WorkforceShift[]>(days.map((d) => [d, []]));
  let openCount = 0;
  for (const s of [...shifts].sort(byStart)) {
    const day = dayOf(s.startsAt);
    if (!inView.has(day)) continue;
    const holder = holderOf(s);
    if (holder === null) {
      open.get(day)?.push(s);
      if (s.status !== "cancelled") openCount++;
      continue;
    }
    const cells = people.get(holder) ?? new Map<string, WorkforceShift[]>(days.map((d) => [d, []]));
    cells.get(day)?.push(s);
    people.set(holder, cells);
    if (s.status !== "cancelled") {
      counts.set(holder, (counts.get(holder) ?? 0) + 1);
      minutes.set(holder, (minutes.get(holder) ?? 0) + minutesOf(s));
    }
  }
  const rows = [...people.entries()]
    .map(([staffId, cells]) => ({
      staffId,
      cells,
      shifts: counts.get(staffId) ?? 0,
      minutes: minutes.get(staffId) ?? 0,
    }))
    .sort(
      (a, b) =>
        nameOf(a.staffId).localeCompare(nameOf(b.staffId)) || a.staffId.localeCompare(b.staffId),
    );
  return { rows, open, openCount };
}

export interface RotaCounts {
  /** Live (not cancelled) shifts. */
  total: number;
  open: number;
  filled: number;
  /** Live shifts not published yet. */
  drafts: number;
}

export function rotaCounts(shifts: readonly WorkforceShift[]): RotaCounts {
  const live = shifts.filter((s) => s.status !== "cancelled");
  const filled = live.filter((s) => holderOf(s) !== null).length;
  return {
    total: live.length,
    open: live.length - filled,
    filled,
    drafts: live.filter((s) => s.publishedAt === null).length,
  };
}

/** The open shifts a manager can still fill: not cancelled, not ended at `now`, soonest first. */
export function fillableOpenShifts(
  shifts: readonly WorkforceOpenShift[],
  now: number = Date.now(),
): WorkforceOpenShift[] {
  return shifts
    .filter((s) => s.status === "open" && Date.parse(s.endsAt) > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
}

// --- findings -----------------------------------------------------------------------------------

const RANK: Record<WorkforcePlanSeverity, number> = { block: 0, warn: 1 };

/** Block before warn, then by kind, so the same list always reads the same way. */
export function byFinding(a: WorkforcePlanFinding, b: WorkforcePlanFinding): number {
  return RANK[a.severity] - RANK[b.severity] || a.kind.localeCompare(b.kind);
}

/** Shift id → its findings, worst first. Findings with no shift are left out. */
export function findingsByShift(
  findings: readonly WorkforcePlanFinding[],
): ReadonlyMap<string, WorkforcePlanFinding[]> {
  const out = new Map<string, WorkforcePlanFinding[]>();
  for (const f of findings) {
    if (!f.shiftId) continue;
    out.set(f.shiftId, [...(out.get(f.shiftId) ?? []), f]);
  }
  for (const list of out.values()) list.sort(byFinding);
  return out;
}

export function worstSeverity(
  findings: readonly WorkforcePlanFinding[] | undefined,
): WorkforcePlanSeverity | null {
  if (!findings || findings.length === 0) return null;
  return findings.some((f) => f.severity === "block") ? "block" : "warn";
}

// --- publish ------------------------------------------------------------------------------------

export type PublishGate =
  /** Nothing to publish in the period. */
  | { kind: "nothing" }
  /** A block finding, or credentials could not be checked while that rule blocks: change the plan. */
  | { kind: "blocked" }
  /** Warnings only: Publish needs a reason of 10 to 500 characters (`ok` once it has one). */
  | { kind: "override"; ok: boolean }
  | { kind: "ready" };

/** Whether Publish may be pressed for a period with `drafts` draft shifts, as the server answered. */
export function publishGate(
  check: Pick<WorkforcePlanCheck, "publish">,
  drafts: number,
  reason: string,
): PublishGate {
  if (drafts === 0) return { kind: "nothing" };
  if (check.publish === "blocked") return { kind: "blocked" };
  if (check.publish === "needs_override") return { kind: "override", ok: reasonOk(reason) };
  return { kind: "ready" };
}

export function reasonOk(reason: string): boolean {
  const n = reason.trim().length;
  return n >= REASON_MIN && n <= REASON_MAX;
}

// --- times --------------------------------------------------------------------------------------

/** Local minutes of the day as "HH:MM" (1440 is "24:00", the end of the day). */
export function minutesToClock(m: number): string {
  const h = Math.floor(m / 60);
  return `${String(h).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "HH:MM" as minutes of the day; "24:00" is 1440; anything else malformed is null. */
export function clockToMinutes(clock: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h === 24 && min === 0) return 1440;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** A shift's start and end from a local date and two clocks; null when the end is not after the start. */
export function shiftWindow(
  day: string,
  start: string,
  end: string,
): { start: string; end: string } | null {
  const a = clockToMinutes(start);
  const b = clockToMinutes(end);
  if (!ISO_DATE.test(day) || a === null || b === null || a >= 1440 || b <= a) return null;
  return {
    start: `${day}T${minutesToClock(a)}`,
    end: b === 1440 ? `${shiftDate(day, 1)}T00:00` : `${day}T${minutesToClock(b)}`,
  };
}

// --- roles and slots ----------------------------------------------------------------------------

export function roleChoice(role: string): RoleChoice {
  return role === "first_aider" || role === "safeguarding_lead" ? role : "other";
}

/** The role word to send: the cover word, or the academy's own word trimmed. */
export function roleOf(choice: RoleChoice, other: string): string {
  return choice === "other" ? other.trim() : choice;
}

export type SlotProblem = "role" | "roleTooLong" | "times" | "staff";

/** What is wrong with a slot, in the order a form shows it; empty when the service will take it. */
export function slotProblems(slot: WorkforceRotaSlotInput): SlotProblem[] {
  const out: SlotProblem[] = [];
  const role = slot.role.trim();
  if (role.length === 0) out.push("role");
  else if (role.length > ROLE_MAX) out.push("roleTooLong");
  if (
    !Number.isInteger(slot.startMinute) ||
    !Number.isInteger(slot.endMinute) ||
    slot.startMinute < 0 ||
    slot.startMinute > 1439 ||
    slot.endMinute > 1440 ||
    slot.endMinute <= slot.startMinute
  )
    out.push("times");
  const staff = slot.requiredStaff ?? 1;
  if (!Number.isInteger(staff) || staff < 1 || staff > SLOT_STAFF_MAX) out.push("staff");
  return out;
}

/** Slots in the order a template reads: by weekday, then start, then role. */
export function sortSlots<
  T extends Pick<WorkforceRotaSlotInput, "weekday" | "startMinute" | "role">,
>(slots: readonly T[]): T[] {
  return [...slots].sort(
    (a, b) =>
      a.weekday - b.weekday || a.startMinute - b.startMinute || a.role.localeCompare(b.role),
  );
}

/** How many shifts a template makes in one week (each slot makes one per seat). */
export function shiftsPerWeek(
  slots: readonly Pick<WorkforceRotaSlotInput, "requiredStaff">[],
): number {
  return slots.reduce((n, s) => n + (s.requiredStaff ?? 1), 0);
}
