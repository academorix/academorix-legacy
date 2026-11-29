import type { FieldError } from "../people/athlete-drafts";
import {
  HISTORY_MAX_YEARS,
  parseHistoryStart,
  readHistoryRows,
  type HistoryJsonRow,
  type HistoryRawRow,
} from "./history-import";

/*
 * Past-matches import for a migrating academy (Oryx import, row MS-1d, G5): the results of matches
 * the old system recorded, one row per match with the final score. The twin of the past-sessions
 * import (`history-import.ts`): the same file shape and re-run rule (`external_id` is the id in the
 * old system; a match already loaded is `exists`, never written twice) and the same window (the
 * match is over, at most ten years back). Pure shapes and validation; the competition service
 * re-runs them with the academy's teams and writes only rows without errors.
 *
 * Scope (recommendation, see the ticket): a final score for a team that scores in goals or points.
 * Sports scored in sets, gala swims, scorers and match events are not imported. A row names
 * its competition (default "Imported matches"); the service files it under a competition made for
 * imports, so an import never changes a live league table.
 */

export const PAST_MATCH_COLUMNS = [
  "external_id",
  "team",
  "opponent",
  "start",
  "home_away",
  "our_score",
  "their_score",
  "venue",
  "competition",
  "duration_minutes",
] as const;
export type PastMatchColumn = (typeof PAST_MATCH_COLUMNS)[number];
export const REQUIRED_PAST_MATCH_COLUMNS: readonly PastMatchColumn[] = [
  "external_id",
  "team",
  "opponent",
  "start",
  "our_score",
  "their_score",
];

export const MAX_PAST_MATCH_ROWS = 1000;
/** The competition name a row without one is filed under. */
export const IMPORTED_MATCHES_COMPETITION = "Imported matches";
export const PAST_MATCH_MAX_SCORE = 99;

export const PAST_MATCH_TEMPLATE_CSV = [
  PAST_MATCH_COLUMNS.join(","),
  "old-3001,U10 Blue,Falcons FC,2026-03-07 10:00,home,3,1,Main pitch,,90",
  "old-3002,U10 Blue,Rovers,2026-03-14 11:30,away,2,2,Rovers ground,Spring league,",
].join("\r\n");

export interface PastMatchContext {
  /** The academy's active teams the caller may load results for. `scoring` is the sport's way of scoring. */
  teams: readonly { id: string; name: string; scoring: "score" | "sets" }[];
  /** IANA zone the academy's wall-clock times are in. */
  timeZone: string;
  /** The current instant (ISO); a match must have ended before it. */
  now: string;
  /** `external_id`s already loaded in this academy. */
  existing: ReadonlySet<string>;
}

export interface PastMatchRow {
  externalId: string;
  teamId: string;
  opponent: string;
  startsAt: string;
  endsAt: string;
  homeAway: "home" | "away";
  ourScore: number;
  theirScore: number;
  venue: string;
  /** The competition the match is filed under. */
  competition: string;
}

export interface PastMatchRowResult {
  line: number;
  raw: HistoryRawRow;
  row: PastMatchRow | null;
  /** Already loaded by an earlier run (same external id): skipped, not an error. */
  exists: boolean;
  errors: readonly FieldError[];
}

export interface PastMatchReport {
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly PastMatchRowResult[];
  total: number;
  /** Rows a commit would create. */
  valid: number;
  /** Rows already loaded. */
  existing: number;
  invalid: number;
}

const EXTERNAL_ID = /^[^\s,;"'<>\\][^\r\n\t,;"'<>\\]{0,79}$/;
const norm = (s: string) => s.trim().toLowerCase();

const score = (cell: string): number | null => {
  if (!/^\d{1,3}$/.test(cell)) return null;
  const n = Number(cell);
  return n <= PAST_MATCH_MAX_SCORE ? n : null;
};

export function validatePastMatchesImport(
  source: { csv?: string | null; rows?: readonly HistoryJsonRow[] | null },
  ctx: PastMatchContext,
): PastMatchReport {
  const read = readHistoryRows(
    source,
    PAST_MATCH_COLUMNS,
    REQUIRED_PAST_MATCH_COLUMNS,
    MAX_PAST_MATCH_ROWS,
    "matches",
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
  const results = read.rows.map(({ line, raw }): PastMatchRowResult => {
    const get = (c: PastMatchColumn) => raw[c]?.trim() ?? "";
    const errors: FieldError[] = [];

    const externalId = get("external_id");
    if (!externalId)
      errors.push({ field: "external_id", message: "Every match needs an external id" });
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
    else if (team.scoring !== "score")
      errors.push({
        field: "team",
        message: `${team.name} scores in sets: past results of set-scored sports aren't imported`,
      });

    const opponent = get("opponent");
    if (!opponent) errors.push({ field: "opponent", message: "Name the opponent" });
    else if (opponent.length > 80)
      errors.push({ field: "opponent", message: "At most 80 characters" });

    const ha = norm(get("home_away")) || "home";
    if (ha !== "home" && ha !== "away")
      errors.push({ field: "home_away", message: "Home or away" });

    const ours = score(get("our_score"));
    const theirs = score(get("their_score"));
    if (ours === null)
      errors.push({
        field: "our_score",
        message: `Our score is a whole number from 0 to ${PAST_MATCH_MAX_SCORE}`,
      });
    if (theirs === null)
      errors.push({
        field: "their_score",
        message: `Their score is a whole number from 0 to ${PAST_MATCH_MAX_SCORE}`,
      });

    const durCell = get("duration_minutes");
    const durationMinutes = durCell ? Number(durCell) : 90;
    if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480)
      errors.push({
        field: "duration_minutes",
        message: "Duration is a whole number of minutes from 5 to 480",
      });

    const venue = get("venue");
    if (venue.length > 120) errors.push({ field: "venue", message: "At most 120 characters" });
    const competition = get("competition") || IMPORTED_MATCHES_COMPETITION;
    if (competition.length > 120)
      errors.push({ field: "competition", message: "At most 120 characters" });

    const startCell = get("start");
    const start = startCell ? parseHistoryStart(startCell, ctx.timeZone) : null;
    let end: Date | null = null;
    if (!start)
      errors.push({
        field: "start",
        message: startCell
          ? `"${startCell}" isn't a date and time — use 2026-03-07 10:00`
          : "Give the start date and time",
      });
    else if (Number.isInteger(durationMinutes) && durationMinutes >= 5) {
      end = new Date(start.getTime() + durationMinutes * 60_000);
      if (end.getTime() > now)
        errors.push({
          field: "start",
          message: "A past match has to be over already — use Schedule for matches to come",
        });
      else if (start.getTime() < oldest)
        errors.push({
          field: "start",
          message: `History goes back at most ${HISTORY_MAX_YEARS} years`,
        });
    }

    const exists = !!externalId && ctx.existing.has(externalId);
    const row: PastMatchRow | null =
      errors.length || !team || !start || !end || ours === null || theirs === null
        ? null
        : {
            externalId,
            teamId: team.id,
            opponent,
            startsAt: start.toISOString(),
            endsAt: end.toISOString(),
            homeAway: ha as "home" | "away",
            ourScore: ours,
            theirScore: theirs,
            venue,
            competition,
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
