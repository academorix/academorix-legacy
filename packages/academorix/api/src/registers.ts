import type { Id, Iso, IsoDate } from "@academorix/domain";

import type { EventSummary } from "./client";

/*
 * Registers (Attendance › Registers) — every session's attendance register by date, team and
 * status, for review. Taking or editing a register stays in the attendance-register drawer
 * (`attendance` + `saveAttendance`); this is the read that finds the ones still open or late.
 *
 * Status: `open` — the session has started (or is today) and nothing is submitted yet, and
 * it ended less than 24 hours ago; `late` — still not submitted 24 hours after the end;
 * `submitted` — handed in, waiting to be confirmed; `confirmed` — locked. Cancelled sessions
 * have no register. A coach sees his own teams' registers (`attendance.view` own-teams).
 */

export type RegisterStatus = "open" | "late" | "submitted" | "confirmed";

export interface RegisterRow {
  /** The session, shaped for the register drawer. */
  session: EventSummary;
  status: RegisterStatus;
  rosterSize: number;
  marked: number;
  present: number;
  /** When the register falls late (end + 24h). */
  dueAt: Iso;
  submittedAt: Iso | null;
  submittedByName: string | null;
  coachNames: readonly string[];
  /** Sent back for correction and not resubmitted yet (2.61): the reviewer's note. */
  rejectReason?: string | null;
}

export interface RegisterQuery {
  from: IsoDate;
  to: IsoDate;
  teamId?: Id<"team">;
  status?: RegisterStatus;
}

export interface RegistersApi {
  /** `GET /attendance/registers` — registers for sessions in [from, to] (inclusive), newest first. */
  attendanceRegisters(query: RegisterQuery): Promise<readonly RegisterRow[]>;
}

export const REGISTER_STATUS_LABEL: Readonly<Record<RegisterStatus, string>> = {
  open: "Open",
  late: "Late",
  submitted: "Submitted",
  confirmed: "Confirmed",
};
