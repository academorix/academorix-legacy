import type { Id } from "@academorix/domain";

import type { Idempotent } from "../idempotency";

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
 * Undo for an import (MS-1e / ACA-688): a preview that changes nothing, then the undo with `confirm: true`. Owners and admins
 * over every row of the import only; the server decides what goes and what stays (rows people worked on since stay).
 *   listAthleteImports            GET  /people/imports                         (the last 50 athlete imports)
 *   athleteImportUndoPreview      GET  /people/imports/:batchId/undo-preview
 *   undoAthleteImport             POST /people/imports/:batchId/undo           (archives, never deletes)
 *   sessionHistoryUndoPreview     GET  /attendance/imports/:batchId/undo-preview
 *   undoSessionHistory            POST /attendance/imports/:batchId/undo       (removes untouched sessions)
 *   attendanceHistoryUndoPreview  GET  /attendance/history/:batchId/undo-preview
 *   undoAttendanceHistory         POST /attendance/history/:batchId/undo       (removes uncorrected marks)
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
  /**
   * The run's record for undoing it (`imb_…`), session history only; null on a dry run or when nothing was created. Past
   * matches have no undo and leave it out.
   */
  batchId?: string | null;
}

export interface AttendanceHistoryImportResult extends HistoryImportReport {
  /** Session ids a commit wrote marks to (empty on a dry run). */
  sessions: readonly string[];
  /** Marks written (0 on a dry run). */
  written: number;
  /** The run's record for undoing it (`imb_…`); null on a dry run or when nothing was written. */
  batchId: string | null;
}

/** One athletes import that created people (ACA-688). Ids and counts only. */
export interface AthleteImportBatch {
  id: string;
  kind: "athletes";
  status: "done" | "undone";
  createdAt: string;
  /** Athletes the import created. */
  count: number;
  /** Of those, how many are not archived now (what an undo could still archive). */
  stillActive: number;
  undoneAt: string | null;
}

/** What an undo of an athletes import would do; nothing changes until the undo is confirmed. */
export interface AthleteImportUndoPreview {
  batchId: string;
  /** false: `reason` says why (already undone, too old, part of it outside your reach). */
  undoable: boolean;
  reason: string | null;
  /** Athletes that would be archived. */
  willArchive: number;
  /** Athletes of this import archived already. */
  alreadyArchived: number;
  /** Athletes that stay because someone worked on them since the import (attendance, a payment, a team place). */
  inUse: number;
  /** Open team places that end with the archive; restoring an athlete does not bring them back. */
  placementsEnding: number;
  /** What the undo does not touch, in the server's words. */
  limits: string;
}

export interface AthleteImportUndoResult {
  archived: number;
  /** Athletes the archive refused for this caller: they stay. */
  kept: number;
  /** Athletes that stay because someone worked on them since the import. */
  inUse: number;
}

/** What an undo of a session-history import would do. */
export interface SessionHistoryUndoPreview {
  batchId: string;
  undoable: boolean;
  reason: string | null;
  /** Sessions an undo would remove. */
  willRemove: number;
  /** Sessions that stay (attendance, RSVPs, bookings, work done since), with the reasons (the first 200). */
  willKeep: number;
  kept: readonly { sessionId: string; reasons: readonly string[] }[];
  limits: string;
}

/** What an undo of an attendance-history import would do. */
export interface AttendanceHistoryUndoPreview {
  batchId: string;
  undoable: boolean;
  reason: string | null;
  /** Marks an undo would remove. */
  willRemove: number;
  /** Marks corrected since the import: they stay (the first 200 listed, ids only). */
  willKeep: number;
  kept: readonly { sessionId: string; athleteId: string; reasons: readonly string[] }[];
}

export interface HistoryUndoResult {
  removed: number;
  kept: number;
}

/** An undo: the import's record and the person's confirmation that they read the preview. */
export interface ImportUndoInput {
  batchId: string;
  /** Must be true; the server refuses an undo without it. */
  confirm: boolean;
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
  /** `GET /people/imports` — the academy's last 50 athlete imports, newest first (owners and admins). */
  listAthleteImports(): Promise<{ items: readonly AthleteImportBatch[] }>;
  /** `GET /people/imports/:batchId/undo-preview` — what an undo would archive and what stays. Changes nothing. */
  athleteImportUndoPreview(input: { batchId: string }): Promise<AthleteImportUndoPreview>;
  /**
   * `POST /people/imports/:batchId/undo` — archives the athletes the import created that nobody worked on since (never
   * deletes; guardians and sent invites stay). Once per import.
   */
  undoAthleteImport(input: Idempotent & ImportUndoInput): Promise<AthleteImportUndoResult>;
  /** `GET /attendance/imports/:batchId/undo-preview` — what an undo of a session-history import would remove. */
  sessionHistoryUndoPreview(input: { batchId: string }): Promise<SessionHistoryUndoPreview>;
  /** `POST /attendance/imports/:batchId/undo` — removes the imported sessions nothing hangs on. Once per import. */
  undoSessionHistory(input: Idempotent & ImportUndoInput): Promise<HistoryUndoResult>;
  /** `GET /attendance/history/:batchId/undo-preview` — what an undo of an attendance-history import would remove. */
  attendanceHistoryUndoPreview(input: { batchId: string }): Promise<AttendanceHistoryUndoPreview>;
  /** `POST /attendance/history/:batchId/undo` — removes the imported marks nobody corrected. Once per import. */
  undoAttendanceHistory(input: Idempotent & ImportUndoInput): Promise<HistoryUndoResult>;
}
