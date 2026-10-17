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
}

export const attendanceCorrected = new Topic<AttendanceCorrectedV1>("attendance-corrected", {
  deliveryGuarantee: "at-least-once",
});
