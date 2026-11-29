import type { FieldError } from "../people/athlete-drafts";
import {
  MAX_SESSION_HISTORY_ROWS,
  REQUIRED_SESSION_HISTORY_COLUMNS,
  SESSION_HISTORY_COLUMNS,
  parseHistoryStart,
  readHistoryRows,
  type HistoryJsonRow,
  type HistoryRawRow,
  type SessionHistoryColumn,
} from "./history-import";
import { localDateOf } from "../scheduling/timezone";

/*
 * Upcoming-sessions import for a migrating academy (ACA-686, MS-1c): the FUTURE timetable of the
 * old system, loaded once into the new one. Pure shapes and validation — the service re-runs them
 * with the academy's teams, spaces, calendar horizon, what is already loaded and a clash finder
 * built from the scheduling engine, and writes only rows without errors.
 *
 * The file is the history importer's file (same columns, CSV text or JSON rows) with the
 * opposite time rule: every session starts in the future (at least `UPCOMING_MIN_LEAD_MINUTES`
 * from now) and no later than the calendar horizon, and `status` is only `scheduled`. A session is
 * identified by its `external_id`: a row already loaded is reported as `exists`, never written
 * twice. A row that would double-book a space, a coach or its own team is invalid.
 */

export const UPCOMING_SESSION_COLUMNS = SESSION_HISTORY_COLUMNS;
export type UpcomingSessionColumn = SessionHistoryColumn;
export const REQUIRED_UPCOMING_SESSION_COLUMNS = REQUIRED_SESSION_HISTORY_COLUMNS;
export const MAX_UPCOMING_SESSION_ROWS = MAX_SESSION_HISTORY_ROWS;
/** A session may start no sooner than this many minutes after the import is run. */
export const UPCOMING_MIN_LEAD_MINUTES = 5;
export const UPCOMING_STATUSES = ["scheduled"] as const;
/** Stored in front of the file's `external_id`, so a history import's ids never collide with these. */
export const UPCOMING_EXTERNAL_ID_PREFIX = "upcoming:";

export const UPCOMING_SESSION_TEMPLATE_CSV = [
  UPCOMING_SESSION_COLUMNS.join(","),
  "new-2001,U10 Blue,training,Tuesday training,2026-12-01 17:00,60,Main pitch,scheduled",
  "new-2002,U10 Blue,match,Friendly vs Falcons,2026-12-05 10:00,90,Away,scheduled",
].join("\r\n");

/** Anything that occupies time: an existing session or an earlier row of the same file. */
export interface UpcomingSlot {
  id: string;
  teamId: string;
  start: string;
  end: string;
  resourceIds: readonly string[];
  coachStaffIds: readonly string[];
}

export type UpcomingClashKind = "resource" | "coach" | "team";

export interface UpcomingClash {
  kind: UpcomingClashKind;
  /** One sentence, safe to show to any console role. */
  message: string;
}

/**
 * Pure clash question: `slot` against the academy's calendar and `earlier` (the file's rows
 * accepted so far). The service answers it with the scheduling engine's own checks.
 */
export type UpcomingClashFinder = (
  slot: UpcomingSlot,
  earlier: readonly UpcomingSlot[],
) => readonly UpcomingClash[];

export interface UpcomingSessionContext {
  /** The academy's active teams the caller may load sessions for. */
  teams: readonly { id: string; name: string }[];
  /** The academy's spaces (not coaches): a `location` that names one books it. */
  resources: readonly { id: string; name: string }[];
  /** IANA zone the academy's wall-clock times are in. */
  timeZone: string;
  /** The current instant (ISO). */
  now: string;
  /** The last instant the calendar is planned to (the regular create path's horizon). */
  horizonEnd: string;
  /** `external_id`s already loaded by an earlier upcoming import in this academy. */
  existing: ReadonlySet<string>;
  /** Clashes with what is already booked and with earlier rows. Absent = no clash check. */
  findClashes?: UpcomingClashFinder;
}

export interface UpcomingSessionRow {
  externalId: string;
  teamId: string;
  kind: "training" | "match";
  title: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  /** The `location` as written; the service shows the space's own label when `resourceIds` is set. */
  venue: string;
  /** The space the `location` names (its id or exact name), else empty. */
  resourceIds: readonly string[];
  status: "scheduled";
}

export interface UpcomingSessionRowResult {
  line: number;
  raw: HistoryRawRow;
  row: UpcomingSessionRow | null;
  /** Already loaded by an earlier run (same external id): skipped, not an error. */
  exists: boolean;
  /** Set when the row is invalid because it double-books (its error is on `start`). */
  clash: UpcomingClashKind | null;
  errors: readonly FieldError[];
}

export interface UpcomingSessionReport {
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly UpcomingSessionRowResult[];
  total: number;
  /** Rows a commit would create. */
  valid: number;
  /** Rows already loaded. */
  existing: number;
  invalid: number;
  /** Invalid rows that clash (also counted in `invalid`). */
  clashes: number;
}

const EXTERNAL_ID = /^[^\s,;"'<>\\][^\r\n\t,;"'<>\\]{0,79}$/;
const norm = (s: string) => s.trim().toLowerCase();

export function validateUpcomingSessionImport(
  source: { csv?: string | null; rows?: readonly HistoryJsonRow[] | null },
  ctx: UpcomingSessionContext,
): UpcomingSessionReport {
  const read = readHistoryRows(
    source,
    UPCOMING_SESSION_COLUMNS,
    REQUIRED_UPCOMING_SESSION_COLUMNS,
    MAX_UPCOMING_SESSION_ROWS,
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
      clashes: 0,
    };
  const now = Date.parse(ctx.now);
  const earliest = now + UPCOMING_MIN_LEAD_MINUTES * 60_000;
  const horizon = Date.parse(ctx.horizonEnd);
  const seen = new Set<string>();
  const accepted: UpcomingSlot[] = [];
  const results = read.rows.map(({ line, raw }): UpcomingSessionRowResult => {
    const get = (c: UpcomingSessionColumn) => raw[c]?.trim() ?? "";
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
    let resourceIds: string[] = [];
    if (venue.length > 120) errors.push({ field: "location", message: "At most 120 characters" });
    else if (venue) {
      const rById = ctx.resources.find((r) => r.id === venue);
      const rByName = ctx.resources.filter((r) => norm(r.name) === norm(venue));
      if (rById) resourceIds = [rById.id];
      else if (rByName.length === 1) resourceIds = [rByName[0]!.id];
      else if (rByName.length > 1)
        errors.push({
          field: "location",
          message: `More than one space is called "${venue}" — use the space's id`,
        });
    }

    const status = norm(get("status")) || "scheduled";
    if (status !== "scheduled")
      errors.push({
        field: "status",
        message:
          status === "cancelled"
            ? "Upcoming sessions load as scheduled — leave a cancelled session out of the file"
            : "Status is scheduled (or empty)",
      });

    // Loaded by an earlier run: reported as such even when its start has passed since.
    const exists = !!externalId && ctx.existing.has(externalId);
    const startCell = get("start");
    const start = startCell ? parseHistoryStart(startCell, ctx.timeZone) : null;
    let end: Date | null = null;
    if (!start)
      errors.push({
        field: "start",
        message: startCell
          ? `"${startCell}" isn't a date and time — use 2026-12-01 17:00`
          : "Give the start date and time",
      });
    else if (Number.isInteger(durationMinutes) && durationMinutes >= 5) {
      end = new Date(start.getTime() + durationMinutes * 60_000);
      if (exists) {
        // Nothing more to check: the row is skipped.
      } else if (start.getTime() < earliest)
        errors.push({
          field: "start",
          message: `An upcoming session starts at least ${UPCOMING_MIN_LEAD_MINUTES} minutes from now — use Import history for sessions that already happened`,
        });
      else if (start.getTime() > horizon)
        errors.push({
          field: "start",
          message: `The calendar is planned to ${localDateOf(new Date(horizon), ctx.timeZone)}; a session can't start after it`,
        });
    }

    let clash: UpcomingClashKind | null = null;
    if (!errors.length && !exists && team && start && end && ctx.findClashes) {
      const slot: UpcomingSlot = {
        id: `upcoming:${externalId}`,
        teamId: team.id,
        start: start.toISOString(),
        end: end.toISOString(),
        resourceIds,
        coachStaffIds: [],
      };
      const found = ctx.findClashes(slot, accepted);
      if (found.length) {
        clash = found[0]!.kind;
        errors.push({ field: "start", message: found[0]!.message });
      } else accepted.push(slot);
    }

    const row: UpcomingSessionRow | null =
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
            resourceIds,
            status: "scheduled",
          };
    return { line, raw, row, exists: row !== null && exists, clash, errors };
  });
  return {
    fileErrors: [],
    ignoredColumns: read.ignoredColumns,
    rows: results,
    total: results.length,
    valid: results.filter((r) => r.row && !r.exists).length,
    existing: results.filter((r) => r.exists).length,
    invalid: results.filter((r) => !r.row).length,
    clashes: results.filter((r) => r.clash).length,
  };
}
