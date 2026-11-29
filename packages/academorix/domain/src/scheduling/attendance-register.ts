/**
 * The attendance register's pure logic, shared by the console drawer and the mobile screen:
 * the register model built from a session sheet and the team roster, "mark all", the display
 * order of the statuses and the time window in which a register may be taken.
 *
 * Data in, data out: nothing here logs, stores or sends anything (attendance is children's data),
 * and nothing here names a sport. Wording and layout stay in the apps; the server's answers
 * (`canConfirm`, `canCorrect`, the version check) stay authoritative.
 */
import type { Id } from "../core/ids";
import type {
  AttendanceMark,
  AttendanceMethod,
  AttendanceSheet,
  AttendanceStatus,
} from "./schedule";

/** The display order of the statuses (counts, toggles, menus): present, late, absent, excused. */
export const ATTENDANCE_ORDER = [
  "present",
  "late",
  "absent",
  "excused",
] as const satisfies readonly AttendanceStatus[];

/** Attendance opens this long before the start (the server enforces it; the UI only shapes). */
export const ATTENDANCE_OPENS_BEFORE_MINUTES = 30;

/** What the register needs of a roster entry (the API's roster entry satisfies it). */
export interface RegisterRosterEntry {
  athlete: { id: Id<"athlete">; firstName: string; lastName: string };
}

/** One athlete's line in the register. `status` is null while the athlete is not marked. */
export interface RegisterRow {
  athleteId: Id<"athlete">;
  status: AttendanceStatus | null;
  method: AttendanceMethod;
  note: string | null;
  /** False for an athlete who has a mark on the sheet but is no longer on the roster. */
  onRoster: boolean;
}

export interface RegisterModel {
  eventId: AttendanceSheet["eventId"];
  state: AttendanceSheet["state"];
  /** Roster athletes by first then last name, then sheet-only athletes by id. */
  rows: readonly RegisterRow[];
  /** Marked athletes per status (every status present, zero included). */
  counts: Readonly<Record<AttendanceStatus, number>>;
  total: number;
  marked: number;
  unmarked: number;
  /** Every athlete has a status. */
  complete: boolean;
  /** Submitted or confirmed sheets and cancelled sessions cannot be edited here. */
  readOnly: boolean;
  /** Not read-only, at least one athlete, and every athlete marked. */
  canSubmit: boolean;
}

export interface RegisterModelOptions {
  /** The session's status when the caller has it from the event; else the sheet's session. */
  eventStatus?: string;
}

function isStatus(value: unknown): value is AttendanceStatus {
  return (ATTENDANCE_ORDER as readonly unknown[]).includes(value);
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b);
}

function emptyCounts(): Record<AttendanceStatus, number> {
  return { present: 0, late: 0, absent: 0, excused: 0 };
}

function summarise(
  base: Pick<RegisterModel, "eventId" | "state">,
  rows: readonly RegisterRow[],
  readOnly: boolean,
): RegisterModel {
  const counts = emptyCounts();
  let marked = 0;
  for (const row of rows) {
    if (row.status) {
      counts[row.status]++;
      marked++;
    }
  }
  const total = rows.length;
  const complete = marked === total;
  return {
    eventId: base.eventId,
    state: base.state,
    rows,
    counts,
    total,
    marked,
    unmarked: total - marked,
    complete,
    readOnly,
    canSubmit: !readOnly && total > 0 && complete,
  };
}

/**
 * The register for a sheet and a roster. Every roster athlete has a row (unmarked until marked,
 * never silently "absent"); an athlete marked on the sheet but off the roster keeps their row so
 * a save does not drop the mark. An unknown status on the sheet is treated as not marked.
 */
export function registerModel(
  sheet: Pick<AttendanceSheet, "eventId" | "state" | "marks" | "session">,
  roster: readonly RegisterRosterEntry[],
  options: RegisterModelOptions = {},
): RegisterModel {
  const markById = new Map<string, AttendanceMark>();
  for (const m of sheet.marks) markById.set(m.athleteId, m);

  const rosterById = new Map<string, RegisterRosterEntry["athlete"]>();
  for (const r of roster)
    if (!rosterById.has(r.athlete.id)) rosterById.set(r.athlete.id, r.athlete);

  const fromRoster = [...rosterById.values()]
    .sort(
      (a, b) =>
        compareText(a.firstName, b.firstName) ||
        compareText(a.lastName, b.lastName) ||
        compareText(a.id, b.id),
    )
    .map((a): RegisterRow => {
      const m = markById.get(a.id);
      return {
        athleteId: a.id,
        status: m && isStatus(m.status) ? m.status : null,
        method: m?.method ?? "manual",
        note: m?.note ?? null,
        onRoster: true,
      };
    });

  const sheetOnly = [...markById.values()]
    .filter((m) => !rosterById.has(m.athleteId))
    .sort((a, b) => compareText(a.athleteId, b.athleteId))
    .map((m): RegisterRow => ({
      athleteId: m.athleteId,
      status: isStatus(m.status) ? m.status : null,
      method: m.method,
      note: m.note ?? null,
      onRoster: false,
    }));

  const eventStatus = options.eventStatus ?? sheet.session?.status;
  const readOnly =
    sheet.state === "submitted" || sheet.state === "confirmed" || eventStatus === "cancelled";

  return summarise(sheet, [...fromRoster, ...sheetOnly], readOnly);
}

/** Set one athlete's status (a manual mark). A read-only register or an unknown athlete is unchanged. */
export function setMark(
  model: RegisterModel,
  athleteId: Id<"athlete">,
  status: AttendanceStatus,
): RegisterModel {
  if (model.readOnly || !isStatus(status)) return model;
  if (!model.rows.some((r) => r.athleteId === athleteId)) return model;
  const rows = model.rows.map((r) =>
    r.athleteId === athleteId && r.status !== status
      ? { ...r, status, method: "manual" as const }
      : r,
  );
  return summarise(model, rows, model.readOnly);
}

/**
 * "Mark all" as one status. By default only athletes not yet marked are filled, so a bulk action
 * never overwrites a mark the coach set; `overwrite: true` is the explicit "mark everyone as".
 * A read-only register is returned unchanged.
 */
export function markAll(
  model: RegisterModel,
  status: AttendanceStatus,
  options: { overwrite?: boolean } = {},
): RegisterModel {
  if (model.readOnly || !isStatus(status)) return model;
  const overwrite = options.overwrite === true;
  const rows = model.rows.map((r) =>
    (overwrite || r.status === null) && r.status !== status
      ? { ...r, status, method: "manual" as const }
      : r,
  );
  return summarise(model, rows, model.readOnly);
}

/** The marks to save: marked athletes only, in row order. Notes and original methods are kept. */
export function registerMarks(model: RegisterModel): AttendanceMark[] {
  const out: AttendanceMark[] = [];
  for (const r of model.rows) {
    if (r.status) {
      out.push({ athleteId: r.athleteId, status: r.status, method: r.method, note: r.note });
    }
  }
  return out;
}

export interface AttendanceWindow {
  /** ISO start of the session. */
  startsAt: string;
  /** ISO end of the session; needed for the closing side of the window. */
  endsAt?: string;
}

export interface AttendanceOpenOptions {
  /** Minutes before the start the register opens. Default 30. */
  opensBeforeMinutes?: number;
  /** Hours after the end the register closes (the academy's `closeAfterHours`); unset = no close. */
  closeAfterHours?: number;
}

/**
 * Is the register open at `now`: from `opensBeforeMinutes` before the start until `closeAfterHours`
 * after the end (when both are known). An unreadable date is closed. The server enforces the
 * window; this only shapes the screen.
 */
export function attendanceOpen(
  session: AttendanceWindow,
  now: Date,
  options: AttendanceOpenOptions = {},
): boolean {
  const start = new Date(session.startsAt).getTime();
  const at = now.getTime();
  if (Number.isNaN(start) || Number.isNaN(at)) return false;
  const before = options.opensBeforeMinutes ?? ATTENDANCE_OPENS_BEFORE_MINUTES;
  if (start - before * 60_000 > at) return false;
  const { closeAfterHours } = options;
  if (session.endsAt !== undefined && closeAfterHours !== undefined && closeAfterHours >= 0) {
    const end = new Date(session.endsAt).getTime();
    if (Number.isNaN(end)) return false;
    if (at > end + closeAfterHours * 3_600_000) return false;
  }
  return true;
}
