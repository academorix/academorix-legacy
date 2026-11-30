import { DIGIT_STAGGER_MS, KIT_MS, WAVE_STAGGER_MS } from "@/src/constants/motion-tokens.constant";

/*
 * The pure part of `code-field.tsx` (mk-otp): which cells are filled, when each digit arrives, when each
 * cell joins the success wave, the shake keyframes, and what the field says to a screen reader. Plain data
 * and functions (no React, no Reanimated) so a node test can pin them, like `story-ring-state.ts`.
 */

/** A code is 4 to 8 digits; 6 is the usual one (sign-in, two-factor). */
export const CODE_MIN = 4;
export const CODE_MAX = 8;
export const CODE_DEFAULT = 6;

export type CodeStatus = "idle" | "success" | "error";

/** Whole length, clamped to 4..8; anything that is not a number is the default. */
export function clampLength(length: number | undefined): number {
  if (length === undefined || !Number.isFinite(length)) return CODE_DEFAULT;
  return Math.max(CODE_MIN, Math.min(CODE_MAX, Math.round(length)));
}

/** Eastern Arabic-Indic and Persian digits typed or pasted on a phone keyboard become Latin ones. */
const NON_LATIN_DIGITS: Record<string, string> = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
};

/** Digits only, Latin, cut to `length`: what the field keeps of whatever was typed, pasted or autofilled. */
export function cleanDigits(text: string, length: number): string {
  const latin = text.replace(/[٠-٩۰-۹]/g, (d) => NON_LATIN_DIGITS[d] ?? d);
  return latin.replace(/\D/g, "").slice(0, clampLength(length));
}

/** One flag per cell: is it filled by the first `shown` digits of `value`. */
export function filledCells(value: string, length: number, shown?: number): boolean[] {
  const total = clampLength(length);
  const count = Math.min(shown ?? value.length, value.length, total);
  return Array.from({ length: total }, (_, i) => i < count);
}

/** The cell that holds the caret: the next empty one, or none when the code is whole. */
export function caretCell(value: string, length: number): number | null {
  const total = clampLength(length);
  return value.length >= total ? null : value.length;
}

export interface Arrival {
  /** Digits showing at the moment the new value renders (before any timer runs). */
  startAt: number;
  /** Then, for each step, `count` digits show after `delayMs`. Empty when everything shows at once. */
  steps: { count: number; delayMs: number }[];
}

/**
 * How a new value reaches the cells. One typed digit, a delete, the first render and reduced motion show
 * at once; a whole code that arrives together (paste, SMS autofill: more than one new digit) shows its
 * digits `DIGIT_STAGGER_MS` apart, the caret following in the next empty cell.
 */
export function plan(prevLength: number, nextLength: number, reduced: boolean): Arrival {
  const added = nextLength - prevLength;
  if (reduced || added <= 1) return { startAt: nextLength, steps: [] };
  const steps = Array.from({ length: added }, (_, k) => ({
    count: prevLength + k + 1,
    delayMs: k * DIGIT_STAGGER_MS,
  }));
  return { startAt: prevLength, steps };
}

/** Where each cell of a shown code (`CodeDisplay`) waits before it arrives: 90 ms apart, 0 under reduced motion. */
export function displayDelays(count: number, reduced: boolean): number[] {
  return Array.from({ length: count }, (_, i) => (reduced ? 0 : i * DIGIT_STAGGER_MS));
}

/** Where each cell waits before it joins the success wave: 40 ms apart, 0 under reduced motion. */
export function waveDelays(count: number, reduced: boolean): number[] {
  return Array.from({ length: count }, (_, i) => (reduced ? 0 : i * WAVE_STAGGER_MS));
}

/** Sideways offsets of the one wrong-code shake, in points; the last returns to rest. */
const SHAKE_OFFSETS = [8, -8, 6, -6, 3, 0] as const;

/** The shake as keyframes whose durations add up to `KIT_MS.shake`; empty under reduced motion. */
export function shakeFrames(reduced: boolean): { to: number; ms: number }[] {
  if (reduced) return [];
  const ms = Math.round(KIT_MS.shake / SHAKE_OFFSETS.length);
  return SHAKE_OFFSETS.map((to) => ({ to, ms }));
}

/** Slot class for a code length: 8 and 7 cells narrow down so the row fits a small phone. */
export function cellClass(length: number): string {
  return clampLength(length) > 6 ? "w-9" : "";
}

export type CodeAnnouncement =
  | { key: "mobile.kit.code.progress"; values: { entered: number; total: number } }
  | { key: "mobile.kit.code.complete"; values: { total: number } }
  | { key: "mobile.kit.code.accepted"; values?: undefined }
  | { key: "mobile.kit.code.wrong"; values?: undefined };

/**
 * What the field says. Success is "accepted"; an error is the wrong-code text (the screen's own
 * `errorMessage`, when there is one, replaces it where the field renders it); otherwise the progress,
 * or "complete" once every digit is in.
 */
export function announcement(
  status: CodeStatus,
  entered: number,
  length: number,
): CodeAnnouncement {
  const total = clampLength(length);
  if (status === "success") return { key: "mobile.kit.code.accepted" };
  if (status === "error") return { key: "mobile.kit.code.wrong" };
  if (entered >= total) return { key: "mobile.kit.code.complete", values: { total } };
  return { key: "mobile.kit.code.progress", values: { entered, total } };
}

/** A shown code is read digit by digit: "4 8 2 9". */
export function spokenDigits(code: string): string {
  return code.split("").join(" ");
}
