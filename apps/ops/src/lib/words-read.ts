import { localDateOf } from "@academorix/domain";

/*
 * The record of a native reader's read of one language (Ops → Website → Words → Languages): the
 * pure rules for what the operator may enter. The server checks the same (a name, a day that is not
 * in the future) and writes the audit row; this file only tells the form before the request.
 */

export const READER_NAME_MAX = 80;

export type ReadProblem = "reader_missing" | "reader_long" | "day_invalid" | "day_future";

/** Today's date in Dubai (the platform's clock) as `YYYY-MM-DD`. */
export function dubaiToday(now: Date = new Date()): string {
  return localDateOf(now, "Asia/Dubai");
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether a string is a real calendar day (`2026-11-31` is not). */
export function isDay(value: string): boolean {
  const m = DAY.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** The first thing wrong with a reader's name and the day they finished, or null when it can be recorded. */
export function readProblem(reader: string, day: string, today: string): ReadProblem | null {
  const name = reader.trim();
  if (name === "") return "reader_missing";
  if (Array.from(name).length > READER_NAME_MAX) return "reader_long";
  if (!isDay(day)) return "day_invalid";
  if (day > today) return "day_future";
  return null;
}
