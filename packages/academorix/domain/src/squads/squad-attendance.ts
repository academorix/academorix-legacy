/**
 * Squad attendance statistics: session counts, late arrivals, absences.
 * Aggregated for coach dashboards and reports.
 */
import type { Id, IsoDate } from "../ids";

export type AttendanceStatus = "present" | "late" | "absent" | "excused" | "pending";

export interface AttendanceRecord {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  status: AttendanceStatus;
  arrivedAt: Date | null;
  markedBy: Id<"user"> | null;
  markedAt: Date | null;
}

export interface SquadAttendanceStats {
  athleteId: Id<"athlete">;
  teamId: Id<"team">;
  /** Date range of the stats. */
  from: IsoDate;
  to: IsoDate;
  /** Total sessions scheduled in the period. */
  sessionsScheduled: number;
  /** Sessions where the athlete was present or late. */
  sessionsAttended: number;
  /** Sessions where the athlete arrived late. */
  sessionsLate: number;
  /** Sessions where the athlete was absent (unexcused). */
  sessionsAbsent: number;
  /** Sessions where the athlete was excused (medical, family, etc.). */
  sessionsExcused: number;
  /** Attendance percentage (attended / scheduled). */
  attendanceRate: number;
  /** Punctuality percentage (on_time / attended). */
  punctualityRate: number;
}

// --- aggregation ------------------------------------------------------------------------------

/**
 * Compute attendance stats from raw records.
 */
export function computeAttendanceStats(
  athleteId: Id<"athlete">,
  teamId: Id<"team">,
  from: IsoDate,
  to: IsoDate,
  records: readonly AttendanceRecord[],
): SquadAttendanceStats {
  const scheduled = records.length;
  const attended = records.filter((r) => r.status === "present" || r.status === "late").length;
  const late = records.filter((r) => r.status === "late").length;
  const absent = records.filter((r) => r.status === "absent").length;
  const excused = records.filter((r) => r.status === "excused").length;

  return {
    athleteId,
    teamId,
    from,
    to,
    sessionsScheduled: scheduled,
    sessionsAttended: attended,
    sessionsLate: late,
    sessionsAbsent: absent,
    sessionsExcused: excused,
    attendanceRate: scheduled > 0 ? attended / scheduled : 0,
    punctualityRate: attended > 0 ? (attended - late) / attended : 0,
  };
}

/**
 * Team-wide attendance summary (for coach dashboards).
 */
export interface TeamAttendanceSummary {
  teamId: Id<"team">;
  from: IsoDate;
  to: IsoDate;
  /** Average attendance rate across the squad. */
  averageAttendanceRate: number;
  /** Average punctuality rate across the squad. */
  averagePunctualityRate: number;
  /** Athletes below the attendance threshold (e.g., 80%). */
  athletesBelowThreshold: readonly {
    athleteId: Id<"athlete">;
    attendanceRate: number;
  }[];
}

/**
 * Attendance thresholds for alerts.
 */
export const ATTENDANCE_THRESHOLDS = {
  /** Below this rate triggers a warning. */
  warning: 0.8,
  /** Below this rate triggers a critical alert. */
  critical: 0.6,
} as const;

export function getAttendanceAlert(rate: number): "none" | "warning" | "critical" {
  if (rate < ATTENDANCE_THRESHOLDS.critical) return "critical";
  if (rate < ATTENDANCE_THRESHOLDS.warning) return "warning";
  return "none";
}
