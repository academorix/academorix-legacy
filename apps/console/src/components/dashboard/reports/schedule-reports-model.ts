/*
 * Pure helpers of scheduled reports (R1-76): the draft of one schedule, whether it is changed, why
 * it cannot be saved yet, the pieces of its "when" sentence, its status, and the input that
 * pauses or resumes it. Structural types, no imports, so a node:test file can run it directly.
 * `blocker` mirrors the domain's `checkReportSchedule`, but answers a code the screen words in the
 * UI language, never the domain's English. The server checks every rule again on save.
 */

export type Cadence = "weekly" | "monthly";

export interface ScheduleDraft {
  savedReportId: string;
  cadence: Cadence;
  /** Weekly: 0 = Sunday to 6 = Saturday. */
  weekday: number;
  /** Monthly: 1 to 28, so every month has the day. */
  dayOfMonth: number;
  /** Whole local hours, 0 to 23, in the academy's time zone: the contract keeps no minutes. */
  hour: number;
  recipientUserIds: string[];
  attachCsv: boolean;
  active: boolean;
}

export interface ScheduleLike {
  id: string;
  savedReportId: string;
  cadence: Cadence;
  weekday: number;
  dayOfMonth: number;
  hour: number;
  recipientUserIds: readonly string[];
  attachCsv: boolean;
  active: boolean;
}

/** The draft a form opens with: the schedule being edited, else a new one for the saved report. */
export function draftOf(
  existing: ScheduleLike | undefined,
  savedReportId: string | null,
): ScheduleDraft {
  return {
    savedReportId: existing?.savedReportId ?? savedReportId ?? "",
    cadence: existing?.cadence ?? "weekly",
    weekday: existing?.weekday ?? 1,
    dayOfMonth: existing?.dayOfMonth ?? 1,
    hour: existing?.hour ?? 7,
    recipientUserIds: [...(existing?.recipientUserIds ?? [])],
    attachCsv: existing?.attachCsv ?? false,
    active: existing?.active ?? true,
  };
}

/** True when the draft differs from where it started (the order of recipients does not count). */
export function isDirty(draft: ScheduleDraft, initial: ScheduleDraft): boolean {
  const sorted = (d: ScheduleDraft) => ({ ...d, recipientUserIds: [...d.recipientUserIds].sort() });
  return JSON.stringify(sorted(draft)) !== JSON.stringify(sorted(initial));
}

/**
 * Whether saving starts emailing people it did not email before: the schedule is active and it is
 * new, was paused, or gains a recipient. Pausing, and an edit that keeps the same audience, save
 * without asking.
 */
export function reachesNewPeople(
  draft: Pick<ScheduleDraft, "active" | "recipientUserIds">,
  existing: Pick<ScheduleLike, "active" | "recipientUserIds"> | undefined,
): "create" | "resume" | "widen" | null {
  if (!draft.active || draft.recipientUserIds.length === 0) return null;
  if (!existing) return "create";
  if (!existing.active) return "resume";
  const had = new Set(existing.recipientUserIds);
  return draft.recipientUserIds.some((id) => !had.has(id)) ? "widen" : null;
}

export type Blocker =
  | "report"
  | "weekday"
  | "dayOfMonth"
  | "hour"
  | "recipients"
  | "tooManyRecipients"
  | "duplicateRecipient";

/** The first thing that stops the draft being saved, or null. */
export function blocker(d: ScheduleDraft, maxRecipients: number): Blocker | null {
  if (!d.savedReportId) return "report";
  if (d.cadence === "weekly" && !(Number.isInteger(d.weekday) && d.weekday >= 0 && d.weekday <= 6))
    return "weekday";
  if (
    d.cadence === "monthly" &&
    !(Number.isInteger(d.dayOfMonth) && d.dayOfMonth >= 1 && d.dayOfMonth <= 28)
  )
    return "dayOfMonth";
  if (!(Number.isInteger(d.hour) && d.hour >= 0 && d.hour <= 23)) return "hour";
  if (d.recipientUserIds.length === 0) return "recipients";
  if (d.recipientUserIds.length > maxRecipients) return "tooManyRecipients";
  if (new Set(d.recipientUserIds).size !== d.recipientUserIds.length) return "duplicateRecipient";
  return null;
}

/** Weekday names (0 = Sunday) in a language; 1 Jan 2023 was a Sunday. */
export function weekdayNames(locale: string): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2023, 0, 1 + i))));
}

/**
 * A whole hour as a clock time in the UI's format locale ("07:00", "7:00 AM", Arabic digits where
 * the language uses them). The hour is a wall-clock hour of the academy's zone, so it is written
 * on a fixed UTC day and never shifted by a zone.
 */
export function hourText(hour: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2023, 0, 1, hour, 0)));
}

/** The pieces the screen words as "Every Monday at 07:00" or "Monthly on day 1 at 07:00". */
export function whenParts(
  s: Pick<ScheduleLike, "cadence" | "weekday" | "dayOfMonth" | "hour">,
  weekdays: readonly string[],
  locale: string,
): { cadence: Cadence; day: string; time: string } {
  return {
    cadence: s.cadence,
    day: s.cadence === "weekly" ? (weekdays[s.weekday] ?? "") : String(s.dayOfMonth),
    time: hourText(s.hour, locale),
  };
}

/** Running or paused; an active schedule carries the time of its next send when the server has one. */
export function scheduleStatus(s: { active: boolean; nextRunAt: string | null }): {
  kind: "active" | "paused";
  nextRunAt: string | null;
} {
  return s.active
    ? { kind: "active", nextRunAt: s.nextRunAt }
    : { kind: "paused", nextRunAt: null };
}

/**
 * How the last run went, from the server's `lastOutcome`: nothing yet, "sent" (the one word the
 * contract documents), or anything else, which is a run that did not send. The reason is the
 * server's English and is never shown as it came.
 */
export function lastRunKind(s: {
  lastRunAt: string | null;
  lastOutcome: string | null;
}): "never" | "sent" | "held" {
  if (!s.lastRunAt) return "never";
  return s.lastOutcome === null || s.lastOutcome === "sent" ? "sent" : "held";
}

/**
 * What `saveReportSchedule` needs to switch a schedule on or off and change nothing else. The
 * field types are the schedule's own, so the contract's input types carry through.
 */
export function toggleInput<S extends ScheduleLike>(
  s: S,
  active: boolean,
): {
  id: S["id"];
  savedReportId: S["savedReportId"];
  cadence: S["cadence"];
  weekday: number;
  dayOfMonth: number;
  hour: number;
  recipientUserIds: S["recipientUserIds"];
  attachCsv: boolean;
  active: boolean;
} {
  return {
    id: s.id,
    savedReportId: s.savedReportId,
    cadence: s.cadence,
    weekday: s.weekday,
    dayOfMonth: s.dayOfMonth,
    hour: s.hour,
    recipientUserIds: s.recipientUserIds,
    attachCsv: s.attachCsv,
    active,
  };
}
