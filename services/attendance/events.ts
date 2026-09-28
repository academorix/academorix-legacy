import { Topic } from "encore.dev/pubsub";

/*
 * `attendance.attendance-submitted` v1 — a register was submitted or confirmed (locked).
 * Reports (attendance analytics) and notifications (a "your child was marked absent" nudge)
 * follow it. Counts only — marks stay in this service.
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
}

export const attendanceSubmitted = new Topic<AttendanceSubmittedV1>("attendance-submitted", {
  deliveryGuarantee: "at-least-once",
});
