import type { CredentialKind, StaffCredential } from "./credentials";
import { latestCredentials } from "./credentials";

/*
 * Training hours against a staff credential (ACA-1507, flag `safety.trainingHours`): a staff member,
 * or `safety.manage`, logs the minutes of a course toward the credential it renews; the academy may
 * set how many minutes a credential needs in its cycle. Pure: the safety service decides with these.
 *
 * A cycle is the credential's own life: from its issue date. Hours count only toward the newest
 * credential of its kind for that person (a superseded one is closed), on a day from its issue
 * date up to today, never in the future. Minutes are whole numbers, 1 to 6,000 (100 hours) for one
 * entry; a target is 0 to 60,000 minutes (1,000 hours), or none. Nothing here holds a certificate
 * number: the credential keeps the last 4 of its reference only, and a certificate is a file ref.
 */

export const TRAINING_ENTRY_MAX_MINUTES = 6000;
export const TRAINING_TARGET_MAX_MINUTES = 60000;
export const TRAINING_TITLE_MAX = 120;

export type TrainingEntryProblem = "minutes" | "title" | "date" | "future" | "before_issue";

export interface TrainingEntryInput {
  minutes: unknown;
  title: unknown;
  doneOn: unknown;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day written YYYY-MM-DD. */
export function isCalendarDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** The entry cleaned, or the first problem with it. */
export function checkTrainingEntry(
  input: TrainingEntryInput,
  credential: Pick<StaffCredential, "issuedOn">,
  today: string,
):
  | { ok: true; minutes: number; title: string; doneOn: string }
  | { ok: false; problem: TrainingEntryProblem } {
  const { minutes, title, doneOn } = input;
  if (
    typeof minutes !== "number" ||
    !Number.isSafeInteger(minutes) ||
    minutes < 1 ||
    minutes > TRAINING_ENTRY_MAX_MINUTES
  )
    return { ok: false, problem: "minutes" };
  const t = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
  if (t.length === 0 || t.length > TRAINING_TITLE_MAX) return { ok: false, problem: "title" };
  if (!isCalendarDay(doneOn)) return { ok: false, problem: "date" };
  if (doneOn > today) return { ok: false, problem: "future" };
  if (doneOn < credential.issuedOn) return { ok: false, problem: "before_issue" };
  return { ok: true, minutes, title: t, doneOn };
}

/** A target in whole minutes (0 to 60,000), or null for none; undefined when not valid. */
export function checkTrainingTarget(v: unknown): number | null | undefined {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isSafeInteger(v)) return undefined;
  return v >= 0 && v <= TRAINING_TARGET_MAX_MINUTES ? v : undefined;
}

/** Whether `credential` is the newest of its kind for its holder (hours count only toward that one). */
export function isCurrentCredential(
  all: readonly StaffCredential[],
  credential: Pick<StaffCredential, "id" | "staffId" | "kind">,
): boolean {
  return latestCredentials(all, credential.staffId).get(credential.kind)?.id === credential.id;
}

export type TrainingProgressState = "no_target" | "to_go" | "done";

export interface TrainingProgress {
  minutesLogged: number;
  minutesRequired: number | null;
  /** 0 when done or with no target. */
  minutesToGo: number;
  state: TrainingProgressState;
}

/** The minutes logged in the cycle against the credential's target. */
export function trainingProgress(
  entries: readonly { minutes: number; doneOn: string }[],
  credential: Pick<StaffCredential, "issuedOn">,
  minutesRequired: number | null,
): TrainingProgress {
  const minutesLogged = entries
    .filter((e) => e.doneOn >= credential.issuedOn)
    .reduce((sum, e) => sum + e.minutes, 0);
  if (minutesRequired === null || minutesRequired === 0)
    return { minutesLogged, minutesRequired, minutesToGo: 0, state: "no_target" };
  const minutesToGo = Math.max(0, minutesRequired - minutesLogged);
  return {
    minutesLogged,
    minutesRequired,
    minutesToGo,
    state: minutesToGo === 0 ? "done" : "to_go",
  };
}

/** The kinds a person's training can count toward, in the board's order. */
export const TRAINING_CREDENTIAL_KINDS: readonly CredentialKind[] = [
  "safeguarding_training",
  "licence",
  "first_aid",
  "background_check",
];
