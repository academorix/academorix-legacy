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
