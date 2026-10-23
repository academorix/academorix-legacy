import type { AttendanceStatus } from "@academorix/domain";

export const ATTENDANCE_ORDER: readonly AttendanceStatus[] = [
  "present",
  "late",
  "absent",
  "excused",
];

/**
 * The mark a `ToggleButtonGroup` selection change asks for, or null when nothing should be
 * sent (no key, an unknown key, or the mark already recorded).
 */
export function pickAttendance(
  keys: Iterable<string>,
  current: AttendanceStatus,
): AttendanceStatus | null {
  for (const k of keys) {
    const s = ATTENDANCE_ORDER.find((o) => o === k);
    if (s && s !== current) return s;
  }
  return null;
}
