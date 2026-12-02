import type { Id, Iso, IsoDate } from "@academorix/domain";

import type { EventSummary } from "../client";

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
  /** First calendar day, in `zone` (UTC when no zone is given). */
  from: IsoDate;
  /** Last calendar day, inclusive, in `zone`. */
  to: IsoDate;
  /**
   * The academy's IANA time zone. The days above, and "today" (a session of today is listed even
   * before it starts), are the academy's: a UTC day turns four hours before a Dubai one does.
   */
  zone?: string;
  teamId?: Id<"team">;
  status?: RegisterStatus;
}

/** The calendar day (`YYYY-MM-DD`) that the instant `at` falls on in an IANA zone. */
export function zoneDay(at: number, zone: string): IsoDate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at)) as IsoDate;
}

/** The zone's offset from UTC at `at`, in ms (positive east of Greenwich). */
function zoneOffsetMs(at: number, zone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(at))
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  const wall = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return wall - Math.floor(at / 1000) * 1000;
}

/** The instant (ms) the calendar day `day` starts in an IANA zone. */
export function zoneDayStart(day: string, zone: string): number {
  const utcMidnight = Date.parse(`${day}T00:00:00.000Z`);
  // The offset at that moment, corrected once for a daylight-saving step inside the day.
  const first = utcMidnight - zoneOffsetMs(utcMidnight, zone);
  return utcMidnight - zoneOffsetMs(first, zone);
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
