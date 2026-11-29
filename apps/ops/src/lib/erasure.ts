import type { OperatorErasureStatus } from "@academorix/api";

/*
 * Operator-started academy erasure on Ops (ACA-2110, pilot agreement v1.3 clause 9.3), pure: which
 * stage an academy is in, what an operator may do there, and the checks the start dialog runs
 * before it sends anything. Presentation only: the server re-checks every one of them (roster
 * `support`, a fresh second factor, the reason rule, the typed name, the end date, and that a
 * take-back comes before `eraseAfter` and only for an operator-started closure).
 */

export type ErasureStage = "none" | "closing" | "erasing" | "erased";

const DAY_MS = 86_400_000;
/** Clause 9.3: the academy's data, backups included, is deleted within 90 days of the end. */
export const EXIT_DEADLINE_DAYS = 90;

export function erasureStage(s: Pick<OperatorErasureStatus, "status">): ErasureStage {
  if (s.status === "closing" || s.status === "erasing" || s.status === "erased") return s.status;
  return "none";
}

/** An academy that is running (or still in setup) can be closed and erased. */
export const canStartErasure = (s: Pick<OperatorErasureStatus, "status">): boolean =>
  s.status === "active" || s.status === "setup";

export type CancelBlock = "not_closing" | "owner_started" | "past_erase_after";

/**
 * Why "Take back" is not offered, or null when it is: only an operator-started closure that is
 * still closing, before `eraseAfter` (from then on erasure may already have started).
 */
export function cancelBlock(
  s: Pick<OperatorErasureStatus, "status" | "source" | "eraseAfter">,
  now: number,
): CancelBlock | null {
  if (s.status !== "closing") return "not_closing";
  if (s.source !== "operator") return "owner_started";
  if (!s.eraseAfter || Date.parse(s.eraseAfter) <= now) return "past_erase_after";
  return null;
}

/** The written deletion confirmation exists once every service has reported. */
export const confirmationReady = (s: Pick<OperatorErasureStatus, "status">): boolean =>
  s.status === "erased";

/** The typed confirmation matches the academy's name exactly (surrounding spaces aside). */
export const nameMatches = (typed: string, name: string): boolean =>
  name.length > 0 && typed.trim() === name;

export type EndedAtProblem = "invalid" | "future";

/**
 * The optional agreement end date (`YYYY-MM-DD` from the date field): empty is fine; it must be a
 * real day, today or earlier (the server refuses a later one).
 */
export function endedAtProblem(value: string, now: number): EndedAtProblem | null {
  const v = value.trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "invalid";
  const t = Date.parse(`${v}T00:00:00.000Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return "invalid";
  if (t > now) return "future";
  return null;
}

/** The day erasure must be complete by: 90 days after the agreement ended; null without one. */
export function exitDeadline(endedAt: string): string | null {
  const v = endedAt.trim();
  if (!v || endedAtProblem(v, Number.POSITIVE_INFINITY)) return null;
  return new Date(Date.parse(`${v}T00:00:00.000Z`) + EXIT_DEADLINE_DAYS * DAY_MS).toISOString();
}

/** The end date as the server takes it (ISO), or null when the field is empty. */
export const endedAtValue = (value: string): string | null =>
  value.trim() ? `${value.trim()}T00:00:00.000Z` : null;

/** How far the services have got: reported out of all expected (while erasing or once erased). */
export function erasureProgress(s: Pick<OperatorErasureStatus, "reported" | "waiting">): {
  reported: number;
  total: number;
} {
  return { reported: s.reported.length, total: s.reported.length + s.waiting.length };
}
