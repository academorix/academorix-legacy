/**
 * Coach notes (§14.1) — a coach's observation on an athlete, written on one of the athlete's
 * teams. `coach_only` notes are read by staff covering that team; `family` notes are also read
 * by the athlete's guardians and the athlete (the server filters — a family client never
 * receives a coach-only note). `canAdd` / `canShare` are the server's answers.
 *
 * Served by the `development` Encore service (`/development/…/notes`).
 */
import type { Id, Iso } from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

export type CoachNoteVisibility = "coach_only" | "family";

export interface CoachNote {
  id: Id<"coachNote">;
  athleteId: Id<"athlete">;
  athleteName: string;
  teamId: Id<"team">;
  teamName: string;
  authorName: string;
  body: string;
  visibility: CoachNoteVisibility;
  /** Free label ("2026/27", "Term 1"); null when not set. */
  period: string | null;
  sharedAt: Iso | null;
  createdAt: Iso;
  canShare: boolean;
}

export interface CoachNoteList {
  items: CoachNote[];
  nextCursor: string | null;
  canAdd: boolean;
}

export interface CoachNotesApi {
  /** One athlete's notes: staff see all on their teams; the family sees `family` notes only. */
  athleteNotes(
    athleteId: Id<"athlete">,
    query?: { cursor?: string; limit?: number },
  ): Promise<CoachNoteList>;
  /** The coach's feed across the teams their grants cover (optionally one team). */
  coachNotes(query?: {
    teamId?: Id<"team"> | null;
    cursor?: string;
    limit?: number;
  }): Promise<CoachNoteList>;
  /** `playercard.assess` on the team; `family` notifies the guardians. */
  addCoachNote(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      teamId: Id<"team">;
      body: string;
      visibility: CoachNoteVisibility;
      period?: string | null;
    },
  ): Promise<CoachNote>;
  /** Share with the family, or take back to coach-only (the same value is a no-op). */
  setCoachNoteVisibility(
    input: Idempotent & { noteId: Id<"coachNote">; visibility: CoachNoteVisibility },
  ): Promise<CoachNote>;
}
