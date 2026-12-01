// Academorix file contract:
// Purpose: events event, part of the attendance module.
// Boundary: what events.event declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * `attendance.attendance-submitted` v1 — a register was submitted or confirmed (locked).
 * Reports (attendance analytics) and notifications (a "your child was marked absent" nudge)
 * follow it. Counts, plus (additive, 2026-09-29) each athlete's mark + RSVP for analytics —
 * statuses only; notes stay in this service.
 */
export interface AttendanceSubmittedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  eventId: string;
  teamId: string;
  scopePath: string;
  state: "submitted" | "confirmed";
  counts: { present: number; late: number; absent: number; excused: number };
  /** Athletes marked absent (unexcused) — notifications tells their guardians. */
  absentAthleteIds: string[];
  occurredAt: string;
  /** Additive: one per athlete on the register (late / excused / RSVP for reports). */
  marks?: {
    athleteId: string;
    status: "present" | "late" | "absent" | "excused";
    /** The RSVP at submit time: confirmed | declined | pending. */
    rsvp: "confirmed" | "declined" | "pending";
    minutesLate: number | null;
  }[];
}

export const attendanceSubmitted = new Topic<AttendanceSubmittedV1>("attendance-submitted", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `attendance.member-checked-in` v1 — a credential was tapped at a gate and the holder checked
 * in (blueprint §13.7). Ids only: no name, no UID. `eventId` is the session the athlete was
 * marked present on; null for a staff holder (logged, no register).
 */
export interface MemberCheckedInV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  gateId: string;
  scopePath: string;
  holderKind: "athlete" | "staff";
  holderId: string;
  eventId: string | null;
  method: "nfc" | "qr";
  occurredAt: string;
}

export const memberCheckedIn = new Topic<MemberCheckedInV1>("member-checked-in", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `attendance.attendance-rejected` v1 (2.61) — a head coach / manager sent a submitted register
 * back for correction. Notifications tells the submitter. The reason is the reviewer's short
 * note (≤ 280, staff to staff); no marks or names travel.
 */
export interface AttendanceRejectedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  eventId: string;
  teamId: string;
  scopePath: string;
  /** The session's title, for the inbox row. */
  title: string;
  /** Who submitted the register (the notification's recipient). */
  submittedBy: string;
  rejectedBy: string;
  reason: string;
  occurredAt: string;
}

export const attendanceRejected = new Topic<AttendanceRejectedV1>("attendance-rejected", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `attendance.consecutive-absence-detected` v1 (2.61) — an athlete reached
 * `attendance.absenceAlertAfter` unexcused absences in a row across the team's confirmed
 * registers. Published once per streak (when the streak first equals the threshold).
 * Notifications sends the guardians the count + team only, and the staff who submitted /
 * confirmed the register an inbox row.
 */
export interface ConsecutiveAbsenceDetectedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  teamId: string;
  teamName: string;
  scopePath: string;
  /** The register that completed the streak. */
  eventId: string;
  count: number;
  /** Staff users who submitted / confirmed that register (the coach inbox rows). */
  coachUserIds: string[];
  occurredAt: string;
}

export const consecutiveAbsenceDetected = new Topic<ConsecutiveAbsenceDetectedV1>(
  "consecutive-absence-detected",
  { deliveryGuarantee: "at-least-once" },
);

type MarkStatus = "present" | "late" | "absent" | "excused";

/*
 * `attendance.attendance-recorded` v1 — one per athlete when a register is first submitted (spec
 * 058 §5.5). Commerce consumes a credit for a chargeable mark (present / late), idempotent on
 * `attendanceEventId` = hash(eventId, athleteId, revision): an offline replay maps to the same id.
 * Ids and statuses only; notes stay here.
 */
export interface AttendanceRecordedV1 {
  version: 1;
  /** = attendanceEventId */
  dedupeKey: string;
  attendanceEventId: string;
  tenantId: string;
  eventId: string;
  athleteId: string;
  teamId: string;
  scopePath: string;
  status: MarkStatus;
  /** present / late — the session was used. */
  chargeable: boolean;
  revision: number;
  occurredAt: string;
  /**
   * Additive (owner decision D6, 2026-11-14): was the academy's billing paused (read-only,
   * suspended, unpaid past the threshold) when the mark was taken? Commerce bills by this, not by
   * the state when it handles the message. Absent = unknown (commerce reads the state itself).
   */
  billingPaused?: boolean;
  /** Additive (D7): the session's start, so an extra knows when parents can no longer approve it. */
  sessionStartsAt?: string;
}

export const attendanceRecorded = new Topic<AttendanceRecordedV1>("attendance-recorded", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `attendance.attendance-corrected` v1 — a recorded mark changed on a submitted or confirmed
 * register. Commerce reverses `supersedesEventId`, then applies this outcome
 * (`attendanceEventId`). `source`: `correction` = `correctMark` (reason audited, never sent);
 * `register_edit` = a coach changed a submitted register before it was confirmed.
 */
export interface AttendanceCorrectedV1 {
  version: 1;
  /** = attendanceEventId */
  dedupeKey: string;
  attendanceEventId: string;
  supersedesEventId: string;
  tenantId: string;
  eventId: string;
  athleteId: string;
  teamId: string;
  scopePath: string;
  previousStatus: MarkStatus;
  status: MarkStatus;
  chargeable: boolean;
  revision: number;
  source: "correction" | "register_edit";
  occurredAt: string;
  /** Additive (D6): billing paused when the correction was made; see `AttendanceRecordedV1`. */
  billingPaused?: boolean;
  /** Additive (D7): the session's start. */
  sessionStartsAt?: string;
}

export const attendanceCorrected = new Topic<AttendanceCorrectedV1>("attendance-corrected", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `attendance.attendance-history-imported` v1 (backlog J2) — a history import wrote marks to
 * confirmed registers. Only reports follows it, so attendance analytics count imported history.
 * It is NOT `attendance-submitted` (that raises "marked absent" notices and absence-streak
 * detection) and NOT `attendance-recorded` (commerce would consume units). Statuses only.
 */
export interface AttendanceHistoryImportedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  registers: {
    eventId: string;
    marks: { athleteId: string; status: "present" | "late" | "absent" | "excused" }[];
  }[];
  occurredAt: string;
}

export const attendanceHistoryImported = new Topic<AttendanceHistoryImportedV1>(
  "attendance-history-imported",
  { deliveryGuarantee: "at-least-once" },
);

/*
 * `attendance.attendance-history-undone` v1 (row MS-1e) — an undo took imported marks out again. Only reports follows it, so the
 * marks it counted from `attendance-history-imported` stop counting. Ids only; silent like the import.
 */
export interface AttendanceHistoryUndoneV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  marks: { eventId: string; athleteId: string }[];
  occurredAt: string;
}

export const attendanceHistoryUndone = new Topic<AttendanceHistoryUndoneV1>(
  "attendance-history-undone",
  { deliveryGuarantee: "at-least-once" },
);

/*
 * `attendance.attendance-conflict-detected` v1 (spec 058 E.31) — an offline mark synced late
 * disagreed with the register: another device had already recorded a different mark for the same
 * athlete since the coach tapped, or the register was confirmed before the mark arrived. The
 * register keeps the mark it has (so commerce moves units once); commerce puts ONE exception in
 * its queue per athlete and session for staff to check. Ids and statuses only.
 */
export interface AttendanceConflictDetectedV1 {
  version: 1;
  /** `conflict:<eventId>:<athleteId>:<idempotency key of the late write>`. */
  dedupeKey: string;
  tenantId: string;
  eventId: string;
  athleteId: string;
  teamId: string;
  scopePath: string;
  /** The mark the register kept. */
  keptStatus: MarkStatus;
  /** The mark that arrived late. */
  incomingStatus: MarkStatus;
  reason: "newer_mark" | "register_confirmed";
  /** When the coach tapped on the device (as the device reported it). */
  recordedAt: string;
  occurredAt: string;
}

export const attendanceConflictDetected = new Topic<AttendanceConflictDetectedV1>(
  "attendance-conflict-detected",
  { deliveryGuarantee: "at-least-once" },
);
