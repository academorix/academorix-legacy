import { TRIAL_DAYS, trialDay } from "@academorix/domain";

/*
 * Trial reminders, pure (no Encore primitive, so it is tested directly). A trial is reminded on the
 * trial days five days before its end and the day before it. Its length is the one it was MADE with
 * (`tenant_plans.trial_days`), never today's catalogue length.
 */

const DAY_MS = 86_400_000;

/**
 * The trial days on which the owner is reminded, for a trial of `trialDays`: five days before the
 * end and the day before it (days 10 and 14 of the code's 15). A short trial skips a day that would
 * fall before day 1.
 */
export const reminderDaysFor = (trialDays: number): number[] =>
  [trialDays - 5, trialDays - 1].filter((d) => d >= 1);

/**
 * The reminder due for a trial at `now`, if any (the latest reminder day reached, not yet sent).
 * `trialDays` is the length the trial was MADE with (stored on its row): the start is the end less
 * that, so a later change of the catalogue's length never shifts a running trial.
 */
export function dueReminder(
  trialEnd: Date,
  lastSent: number | null,
  now: Date,
  trialDays: number = TRIAL_DAYS,
): number | null {
  if (now.getTime() >= trialEnd.getTime()) return null;
  const day = trialDay(new Date(trialEnd.getTime() - trialDays * DAY_MS), now);
  const due = reminderDaysFor(trialDays).filter((d) => d <= day && d > (lastSent ?? 0));
  return due.length ? Math.max(...due) : null;
}
