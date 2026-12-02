import { parseCsv, type FieldError } from "../people/athlete-drafts";
import { localDateOf, zonedWallToUtc } from "../scheduling/timezone";

/*
 * History import for a migrating academy (backlog J2): past sessions, then the attendance marks
 * of those sessions. Pure shapes and validation — the services re-run them with the academy's
 * teams, time zone, season and what is already loaded, and write only rows without errors.
 *
 * Both files come as CSV text or as JSON rows with the same keys. Re-runs are safe: a session is
 * identified by its `external_id` (the id in the old system) and a mark by (session external id,
 * athlete), so a row already loaded is reported as `exists`, never written twice.
 */

export const SESSION_HISTORY_COLUMNS = [
  "external_id",
  "team",
  "kind",
  "title",
  "start",
  "duration_minutes",
  "location",
  "status",
] as const;
export type SessionHistoryColumn = (typeof SESSION_HISTORY_COLUMNS)[number];
export const REQUIRED_SESSION_HISTORY_COLUMNS: readonly SessionHistoryColumn[] = [
  "external_id",
  "team",
  "title",
  "start",
];

export const ATTENDANCE_HISTORY_COLUMNS = ["external_id", "athlete", "status", "note"] as const;
export type AttendanceHistoryColumn = (typeof ATTENDANCE_HISTORY_COLUMNS)[number];
export const REQUIRED_ATTENDANCE_HISTORY_COLUMNS: readonly AttendanceHistoryColumn[] = [
  "external_id",
  "athlete",
  "status",
];

export const MAX_SESSION_HISTORY_ROWS = 1000;
export const MAX_ATTENDANCE_HISTORY_ROWS = 5000;
/** How far back history may go. */
export const HISTORY_MAX_YEARS = 10;
export const HISTORY_STATUSES = ["scheduled", "cancelled"] as const;
export const HISTORY_ATTENDANCE_STATUSES = ["present", "late", "absent", "excused"] as const;

export const SESSION_HISTORY_TEMPLATE_CSV = [
  SESSION_HISTORY_COLUMNS.join(","),
  "old-1001,U10 Blue,training,Tuesday training,2026-03-03 17:00,60,Main pitch,scheduled",
  "old-1002,U10 Blue,match,Friendly vs Falcons,2026-03-07 10:00,90,Away,scheduled",
].join("\r\n");

export const ATTENDANCE_HISTORY_TEMPLATE_CSV = [
  ATTENDANCE_HISTORY_COLUMNS.join(","),
  "old-1001,ATH-000123,present,",
  "old-1001,ATH-000124,excused,Family trip",
].join("\r\n");

/** One row as the caller sent it, keys already normalised to the column names. */
export type HistoryRawRow = Record<string, string>;
export type HistoryJsonRow = Record<string, string | number | boolean | null | undefined>;

/** The file's rows (with their 1-based line) from CSV text or JSON rows, plus header findings. */
export interface HistoryRows {
  fileErrors: string[];
  ignoredColumns: string[];
  rows: { line: number; raw: HistoryRawRow }[];
}

const normKey = (k: string) =>
  k
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
const norm = (s: string) => s.trim().toLowerCase();

export function readHistoryRows(
  source: { csv?: string | null; rows?: readonly HistoryJsonRow[] | null },
  columns: readonly string[],
  required: readonly string[],
  maxRows: number,
  noun: string,
): HistoryRows {
  const fileErrors: string[] = [];
  const ignored = new Set<string>();
  let rows: { line: number; raw: HistoryRawRow }[] = [];
  const hasCsv = typeof source.csv === "string" && source.csv.trim() !== "";
  const hasJson = Array.isArray(source.rows) && source.rows.length > 0;
  if (hasCsv && hasJson) fileErrors.push("Send the rows as CSV or as JSON, not both");
  else if (hasCsv) {
    const parsed = parseCsv(source.csv!);
    const index = new Map<string, number>();
    parsed[0]!.cells.forEach((cell, i) => {
      const h = normKey(cell);
      if (columns.includes(h) && !index.has(h)) index.set(h, i);
      else ignored.add(cell);
    });
    const missing = required.filter((c) => !index.has(c));
    if (missing.length)
      fileErrors.push(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
    rows = parsed.slice(1).map(({ line, cells }) => {
      const raw: HistoryRawRow = {};
      for (const [col, i] of index) raw[col] = (cells[i] ?? "").trim();
      return { line, raw };
    });
  } else if (hasJson) {
    source.rows!.forEach((r, i) => {
      const raw: HistoryRawRow = {};
      for (const [k, v] of Object.entries(r)) {
        const h = normKey(k);
        if (columns.includes(h)) raw[h] = v === null || v === undefined ? "" : String(v).trim();
        else ignored.add(k);
      }
      rows.push({ line: i + 1, raw });
    });
    const keys = new Set(rows.flatMap((r) => Object.keys(r.raw)));
    const missing = required.filter((c) => !keys.has(c));
    if (missing.length)
      fileErrors.push(`Missing field${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  } else fileErrors.push("The file is empty");
  if (!fileErrors.length && rows.length === 0) fileErrors.push(`No ${noun} below the header row`);
  if (rows.length > maxRows)
    fileErrors.push(`At most ${maxRows} ${noun} per file — this one has ${rows.length}`);
  return { fileErrors, ignoredColumns: [...ignored], rows: fileErrors.length ? [] : rows };
}

// --- sessions ------------------------------------------------------------------------------------

export interface SessionHistoryContext {
  /** The academy's active teams the caller may load history for. */
  teams: readonly { id: string; name: string }[];
  /** IANA zone the academy's wall-clock times are in. */
  timeZone: string;
  /** The current instant (ISO); a session must have ended before it. */
  now: string;
  /** The calendar season's last day: history can't start after it. Null = no season set. */
  seasonEndsOn: string | null;
  /** `external_id`s already loaded in this academy. */
  existing: ReadonlySet<string>;
}

export interface SessionHistoryRow {
  externalId: string;
  teamId: string;
  kind: "training" | "match";
  title: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  venue: string;
  status: "scheduled" | "cancelled";
}

export interface SessionHistoryRowResult {
  line: number;
  raw: HistoryRawRow;
  row: SessionHistoryRow | null;
  /** Already loaded by an earlier run (same external id): skipped, not an error. */
  exists: boolean;
  errors: readonly FieldError[];
}

export interface SessionHistoryReport {
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly SessionHistoryRowResult[];
  total: number;
  /** Rows a commit would create. */
  valid: number;
  /** Rows already loaded. */
  existing: number;
  invalid: number;
}

const EXTERNAL_ID = /^[^\s,;"'<>\\][^\r\n\t,;"'<>\\]{0,79}$/;
const LOCAL = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/** `2026-03-03 17:00` (academy time) or an ISO instant with `Z` / an offset → a Date, or null. */
export function parseHistoryStart(value: string, timeZone: string): Date | null {
  const v = value.trim();
  const local = LOCAL.exec(v);
  if (local) {
    const [, date, hh, mm] = local;
    if (Number(hh) > 23 || Number(mm) > 59) return null;
    const d = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return null;
    return zonedWallToUtc(`${date}T${hh}:${mm}` as never, timeZone);
  }
  if (ISO_INSTANT.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function validateSessionHistoryImport(
  source: { csv?: string | null; rows?: readonly HistoryJsonRow[] | null },
  ctx: SessionHistoryContext,
): SessionHistoryReport {
  const read = readHistoryRows(
    source,
    SESSION_HISTORY_COLUMNS,
    REQUIRED_SESSION_HISTORY_COLUMNS,
    MAX_SESSION_HISTORY_ROWS,
    "sessions",
  );
  if (read.fileErrors.length)
    return {
      fileErrors: read.fileErrors,
      ignoredColumns: read.ignoredColumns,
      rows: [],
      total: 0,
      valid: 0,
      existing: 0,
      invalid: 0,
    };
  const now = Date.parse(ctx.now);
  const oldest = now - HISTORY_MAX_YEARS * 365 * 86_400_000;
  const seen = new Set<string>();
  const results = read.rows.map(({ line, raw }): SessionHistoryRowResult => {
    const get = (c: SessionHistoryColumn) => raw[c]?.trim() ?? "";
    const errors: FieldError[] = [];

    const externalId = get("external_id");
    if (!externalId)
      errors.push({ field: "external_id", message: "Every session needs an external id" });
    else if (!EXTERNAL_ID.test(externalId))
      errors.push({
        field: "external_id",
        message: "The external id is at most 80 characters, without commas, quotes or line breaks",
      });
    else if (seen.has(externalId))
      errors.push({ field: "external_id", message: `"${externalId}" appears twice in the file` });
    else seen.add(externalId);

    const teamCell = get("team");
    const byId = ctx.teams.find((t) => t.id === teamCell);
    const byName = ctx.teams.filter((t) => norm(t.name) === norm(teamCell));
    const team = byId ?? (byName.length === 1 ? byName[0] : undefined);
    if (!team)
      errors.push({
        field: "team",
        message: !teamCell
          ? "Name the team"
          : byName.length > 1
            ? `More than one team is called "${teamCell}" — use the team's id`
            : `No team called "${teamCell}"`,
      });

    const kind = norm(get("kind")) || "training";
    if (kind !== "training" && kind !== "match")
      errors.push({ field: "kind", message: "Kind is training or match" });

    const title = get("title");
    if (!title) errors.push({ field: "title", message: "A session needs a title" });
    else if (title.length > 120) errors.push({ field: "title", message: "At most 120 characters" });

    const durCell = get("duration_minutes");
    const durationMinutes = durCell ? Number(durCell) : 60;
    if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480)
      errors.push({
        field: "duration_minutes",
        message: "Duration is a whole number of minutes from 5 to 480",
      });

    const venue = get("location");
    if (venue.length > 120) errors.push({ field: "location", message: "At most 120 characters" });

    const status = norm(get("status")) || "scheduled";
    if (status !== "scheduled" && status !== "cancelled")
      errors.push({ field: "status", message: "Status is scheduled or cancelled" });

    const startCell = get("start");
    const start = startCell ? parseHistoryStart(startCell, ctx.timeZone) : null;
    let end: Date | null = null;
    if (!start)
      errors.push({
        field: "start",
        message: startCell
          ? `"${startCell}" isn't a date and time — use 2026-03-03 17:00`
          : "Give the start date and time",
      });
    else if (Number.isInteger(durationMinutes) && durationMinutes >= 5) {
      end = new Date(start.getTime() + durationMinutes * 60_000);
      if (end.getTime() > now)
        errors.push({
          field: "start",
          message: "History has to be over already — use Schedule for sessions to come",
        });
      else if (start.getTime() < oldest)
        errors.push({
          field: "start",
          message: `History goes back at most ${HISTORY_MAX_YEARS} years`,
        });
      else if (ctx.seasonEndsOn && localDateOf(start, ctx.timeZone) > ctx.seasonEndsOn)
        errors.push({
          field: "start",
          message: `The season ended on ${ctx.seasonEndsOn}; history can't start after it`,
        });
    }

    const exists = !!externalId && ctx.existing.has(externalId);
    const row =
      errors.length || !team || !start || !end
        ? null
        : {
            externalId,
            teamId: team.id,
            kind: kind as "training" | "match",
            title,
            startsAt: start.toISOString(),
            endsAt: end.toISOString(),
            durationMinutes,
            venue,
            status: status as "scheduled" | "cancelled",
          };
    return { line, raw, row, exists: row !== null && exists, errors };
  });
  const existing = results.filter((r) => r.exists).length;
  const valid = results.filter((r) => r.row && !r.exists).length;
  return {
    fileErrors: [],
    ignoredColumns: read.ignoredColumns,
    rows: results,
    total: results.length,
    valid,
    existing,
    invalid: results.filter((r) => !r.row).length,
  };
}

// --- attendance ----------------------------------------------------------------------------------

export interface AttendanceHistoryContext {
  /**
   * Imported sessions by external id, with the team's current roster: a mark is for an athlete
   * on it (the athlete exists in the academy and plays for that team).
   */
  sessions: ReadonlyMap<
    string,
    { eventId: string; status: string; athleteIds?: readonly string[] }
  >;
  /**
   * The athletes the file names, by the text it used (a public `ath_…` id or a display id such
   * as `ATH-000123`, matched case-insensitively) → the public athlete id.
   */
  athletes: ReadonlyMap<string, string>;
  /** `<eventId>:<athleteId>` → the status already recorded. */
  existing: ReadonlyMap<string, string>;
  /** Sessions whose register was already started the normal way: history can't be added to it. */
  blockedEvents?: ReadonlySet<string>;
}

export interface AttendanceHistoryRow {
  externalId: string;
  eventId: string;
  athleteId: string;
  status: "present" | "late" | "absent" | "excused";
  note: string | null;
}

export interface AttendanceHistoryRowResult {
  line: number;
  raw: HistoryRawRow;
  row: AttendanceHistoryRow | null;
  /** Same mark already recorded by an earlier run: skipped, not an error. */
  exists: boolean;
  errors: readonly FieldError[];
}

export interface AttendanceHistoryReport {
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly AttendanceHistoryRowResult[];
  total: number;
  valid: number;
  existing: number;
  invalid: number;
}

/** The session external ids an attendance file names (to look the sessions up before validating). */
export function attendanceHistoryExternalIds(source: {
  csv?: string | null;
  rows?: readonly HistoryJsonRow[] | null;
}): string[] {
  const read = readHistoryRows(
    source,
    ATTENDANCE_HISTORY_COLUMNS,
    REQUIRED_ATTENDANCE_HISTORY_COLUMNS,
    MAX_ATTENDANCE_HISTORY_ROWS,
    "marks",
  );
  return [...new Set(read.rows.map((r) => r.raw.external_id ?? "").filter(Boolean))];
}

/** The athlete cells of an attendance file (to look the display ids up before validating). */
export function attendanceHistoryAthleteRefs(source: {
  csv?: string | null;
  rows?: readonly HistoryJsonRow[] | null;
}): string[] {
  const read = readHistoryRows(
    source,
    ATTENDANCE_HISTORY_COLUMNS,
    REQUIRED_ATTENDANCE_HISTORY_COLUMNS,
    MAX_ATTENDANCE_HISTORY_ROWS,
    "marks",
  );
  return [...new Set(read.rows.map((r) => r.raw.athlete ?? "").filter(Boolean))];
}

export function validateAttendanceHistoryImport(
  source: { csv?: string | null; rows?: readonly HistoryJsonRow[] | null },
  ctx: AttendanceHistoryContext,
): AttendanceHistoryReport {
  const read = readHistoryRows(
    source,
    ATTENDANCE_HISTORY_COLUMNS,
    REQUIRED_ATTENDANCE_HISTORY_COLUMNS,
    MAX_ATTENDANCE_HISTORY_ROWS,
    "marks",
  );
  if (read.fileErrors.length)
    return {
      fileErrors: read.fileErrors,
      ignoredColumns: read.ignoredColumns,
      rows: [],
      total: 0,
      valid: 0,
      existing: 0,
      invalid: 0,
    };
  const athletes = new Map([...ctx.athletes].map(([k, v]) => [k.trim().toLowerCase(), v]));
  const seen = new Set<string>();
  const results = read.rows.map(({ line, raw }): AttendanceHistoryRowResult => {
    const get = (c: AttendanceHistoryColumn) => raw[c]?.trim() ?? "";
    const errors: FieldError[] = [];

    const externalId = get("external_id");
    const session = ctx.sessions.get(externalId);
    if (!externalId)
      errors.push({ field: "external_id", message: "Name the session's external id" });
    else if (!session)
      errors.push({
        field: "external_id",
        message: `No imported session has the external id "${externalId}" — load the sessions first`,
      });
    else if (session.status === "cancelled")
      errors.push({
        field: "external_id",
        message: `"${externalId}" was cancelled — it has no register`,
      });
    else if (ctx.blockedEvents?.has(session.eventId))
      errors.push({
        field: "external_id",
        message: `"${externalId}" already has a register that is still open — finish it from Attendance`,
      });

    const athleteCell = get("athlete");
    const athleteId = athletes.get(athleteCell.toLowerCase());
    if (!athleteCell) errors.push({ field: "athlete", message: "Name the athlete" });
    else if (!athleteId)
      errors.push({ field: "athlete", message: `No athlete found for "${athleteCell}"` });

    if (session?.athleteIds && athleteId && !session.athleteIds.includes(athleteId))
      errors.push({
        field: "athlete",
        message: `"${athleteCell}" isn't on this session's team — add them to the team first`,
      });

    const status = norm(get("status"));
    if (!(HISTORY_ATTENDANCE_STATUSES as readonly string[]).includes(status))
      errors.push({
        field: "status",
        message: `Status is one of ${HISTORY_ATTENDANCE_STATUSES.join(", ")}`,
      });

    const note = get("note");
    if (note.length > 280)
      errors.push({ field: "note", message: "Keep notes under 280 characters" });

    if (session && athleteId) {
      const key = `${session.eventId}:${athleteId}`;
      if (seen.has(key))
        errors.push({ field: "athlete", message: "This athlete is marked twice for the session" });
      else seen.add(key);
      const before = ctx.existing.get(key);
      if (before !== undefined && before !== status)
        errors.push({
          field: "status",
          message: `Already recorded as ${before} — correct it from the register, not the import`,
        });
    }

    const row =
      errors.length || !session || !athleteId
        ? null
        : {
            externalId,
            eventId: session.eventId,
            athleteId,
            status: status as AttendanceHistoryRow["status"],
            note: note || null,
          };
    const exists = row !== null && ctx.existing.get(`${row.eventId}:${row.athleteId}`) === status;
    return { line, raw, row, exists, errors };
  });
  return {
    fileErrors: [],
    ignoredColumns: read.ignoredColumns,
    rows: results,
    total: results.length,
    valid: results.filter((r) => r.row && !r.exists).length,
    existing: results.filter((r) => r.exists).length,
    invalid: results.filter((r) => !r.row).length,
  };
}
