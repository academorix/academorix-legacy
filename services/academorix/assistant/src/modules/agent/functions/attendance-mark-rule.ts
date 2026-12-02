import { createHash } from "node:crypto";

/*
 * The coach's mark_attendance (agent/tools/attendance-mark.ts, ACA-2722), the pure part: the
 * marks a coach asked for, checked before anything is shown, and what the approval is bound to.
 * Attendance itself decides who may take the register and whether it is still open; this never
 * restates that. Children appear by first name with their AI consent only (the handles come from
 * session_details, which lists consented athletes only), and no free text is ever written: a mark
 * is a status word and, for late, the minutes. No note.
 */

export const MARK_STATUSES: readonly ["present", "late", "absent", "excused"] = [
  "present",
  "late",
  "absent",
  "excused",
];
export type MarkStatus = (typeof MARK_STATUSES)[number];

/** At most this many marks in one approval (a squad; the rest in another). */
export const MARKS_MAX = 30;

export const MARK_TWICE = "Each athlete can have only one mark in one approval.";
export const MARK_LATE_ONLY = "Minutes late go only with a late mark.";

export interface MarkWanted {
  athleteId: string;
  firstName: string;
  status: MarkStatus;
  minutesLate: number | null;
}

/** Why these marks can't go on one card, or null. */
export function marksRefusal(marks: readonly MarkWanted[]): string | null {
  if (new Set(marks.map((m) => m.athleteId)).size !== marks.length) return MARK_TWICE;
  if (marks.some((m) => m.minutesLate !== null && m.status !== "late")) return MARK_LATE_ONLY;
  return null;
}

/** What a mark_attendance approval is bound to: the session and the marks, by athlete id. */
export const marksSubject = (
  eventId: string,
  marks: readonly MarkWanted[],
): Record<string, unknown> => ({
  eventId,
  marks: [...marks]
    .sort((x, y) => x.athleteId.localeCompare(y.athleteId))
    .map((m) => ({ athleteId: m.athleteId, status: m.status, minutesLate: m.minutesLate })),
});

/** The approved marks back out of a subject (only what the person approved is written). */
export function marksFromSubject(s: Record<string, unknown>): {
  eventId: string;
  marks: { athleteId: string; status: MarkStatus; minutesLate: number | null }[];
} | null {
  if (typeof s.eventId !== "string" || !Array.isArray(s.marks)) return null;
  const marks = s.marks.flatMap((m: unknown) => {
    if (!m || typeof m !== "object") return [];
    const row = Object.fromEntries(Object.entries(m));
    const status = MARK_STATUSES.find((x) => x === row.status);
    if (typeof row.athleteId !== "string" || !status) return [];
    const late = typeof row.minutesLate === "number" ? row.minutesLate : null;
    return [{ athleteId: row.athleteId, status, minutesLate: late }];
  });
  return marks.length === s.marks.length ? { eventId: s.eventId, marks } : null;
}

const WORD: Record<MarkStatus, string> = {
  present: "present",
  late: "late",
  absent: "absent",
  excused: "excused",
};

/** The approval card's lines: one per athlete, first name and mark. */
export const markLines = (marks: readonly MarkWanted[]): string[] =>
  marks.map(
    (m) =>
      `${m.firstName}: ${WORD[m.status]}${m.status === "late" && m.minutesLate !== null ? ` (${m.minutesLate} min)` : ""}`,
  );

/**
 * One Idempotency-Key per athlete from the approval's key, so a replayed approval writes each mark
 * once and two athletes never share a key (the approval's key, then a digest of the athlete id).
 */
export const markKey = (writeKey: string, athleteId: string): string =>
  `${writeKey}-${createHash("sha256").update(athleteId).digest("hex").slice(0, 12)}`;
