import type { Id } from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/*
 * History import for a migrating academy (backlog J2, J6, J7): past sessions and their attendance,
 * held family invites, bulk "set season" for teams. The row shapes and columns live in
 * `@academorix/domain` (`history-import`, `team-import`); the server re-validates every file.
 *
 *   importSessionHistory     POST /schedule/sessions/history  (owner only; silent: no notices)
 *   importAttendanceHistory  POST /attendance/history         (owner only; no alerts, no units used)
 *   sendHeldFamilyInvites    POST /people/invites/send-held   (releases invites an import held)
 *   setTeamsSeason           PUT  /tenancy/teams/season
 *   bulkEditTeams            PUT  /tenancy/teams/bulk-edit    (T19: one field on many teams)
 *
 * Starting a membership without a first invoice is `startAthleteMembership` (memberships.ts).
 */

/** The one team field a bulk edit changes (T19). */
export type TeamBulkField = "headCoach" | "ageGroup" | "level" | "capacity";

/** Per team: changed · already that value · not there / not yours · refused (archived, coach not cleared). */
export type TeamBulkOutcome = "updated" | "unchanged" | "not_found" | "refused";

export interface BulkEditTeamsInput {
  teamIds: readonly Id<"team">[];
  field: TeamBulkField;
  /** `headCoach`: who becomes head coach (the previous head stays on as assistant). */
  headCoachStaffId?: Id<"staff">;
  ageGroup?: string;
  level?: string;
  capacity?: number;
}

export interface BulkEditTeamsResult {
  results: readonly { teamId: string; outcome: TeamBulkOutcome; reason: string | null }[];
  updated: number;
}

/** A JSON row of a history file: the same keys as the CSV header. */
export type HistoryImportJsonRow = Readonly<Record<string, string | number | null>>;

export interface HistoryImportRowView {
  /** 1-based line in the CSV (the row's position for JSON). */
  line: number;
  raw: Readonly<Record<string, string>>;
  errors: readonly { field: string; message: string }[];
  /** Already loaded by an earlier run (same external id / same mark): skipped, not an error. */
  exists: boolean;
}

interface HistoryImportReport {
  dryRun: boolean;
  total: number;
  /** Rows a commit creates (or created). */
  valid: number;
  /** Rows already loaded. */
  existing: number;
  invalid: number;
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly HistoryImportRowView[];
}

export interface SessionHistoryImportResult extends HistoryImportReport {
  /** Public session ids a commit created (empty on a dry run). */
  created: readonly string[];
}

export interface AttendanceHistoryImportResult extends HistoryImportReport {
  /** Session ids a commit wrote marks to (empty on a dry run). */
  sessions: readonly string[];
  /** Marks written (0 on a dry run). */
  written: number;
}

/** Send CSV text or JSON rows, not both. */
export interface HistoryImportSource {
  csv?: string;
  rows?: readonly HistoryImportJsonRow[];
  /** `true` → the per-row report only; `false` → writes every valid row (all or nothing). */
  dryRun: boolean;
}

export interface HistoryImportApi {
  /**
   * `POST /schedule/sessions/history` — load past sessions (external_id, team, kind, title, start,
   * duration_minutes, location, status). Owner only; every session must be over, at most 10 years
   * old and not after the season's end. Re-runs skip what is loaded. Nobody is notified.
   */
  importSessionHistory(
    input: Idempotent & HistoryImportSource,
  ): Promise<SessionHistoryImportResult>;
  /**
   * `POST /competition/matches/past` (Oryx import, MS-1d) — load past match results (external_id,
   * team, opponent, start, home_away, our_score, their_score, venue, competition,
   * duration_minutes). Owners, admins and branch managers; every match must be over and at most 10
   * years old; goals or points only (no sets). Matches are filed in an "Imported matches"
   * competition, so no live table changes. `created` holds fixture ids. Re-runs skip what is loaded.
   */
  importPastMatches(input: Idempotent & HistoryImportSource): Promise<SessionHistoryImportResult>;
  /**
   * `POST /attendance/history` — marks of imported sessions (external_id, athlete, status, note).
   * Owner only; the athlete is a public id or display id on the session's team roster.
   */
  importAttendanceHistory(
    input: Idempotent & HistoryImportSource,
  ): Promise<AttendanceHistoryImportResult>;
  /**
   * `POST /people/invites/send-held` — send the invites an import held back (≤ 100 per call; call
   * again while `remaining` is above zero). `athleteIds` narrows it to some children.
   */
  sendHeldFamilyInvites(
    input: Idempotent & { athleteIds?: readonly Id<"athlete">[] },
  ): Promise<{ sent: number; remaining: number }>;
  /**
   * `PUT /tenancy/teams/season` — put teams into one season (null = none). Teams already there
   * are left alone; a closed or archived season is refused.
   */
  setTeamsSeason(
    input: Idempotent & { teamIds: readonly Id<"team">[]; seasonId: Id<"season"> | null },
  ): Promise<{ updated: readonly string[]; unchanged: readonly string[] }>;
  /**
   * `PUT /tenancy/teams/bulk-edit` — set one field (head coach, age group, level or capacity) on
   * many teams. `structure.edit` on each team; one answer per id; audited once.
   */
  bulkEditTeams(input: Idempotent & BulkEditTeamsInput): Promise<BulkEditTeamsResult>;
}
