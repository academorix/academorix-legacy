import { partialAnswer, type Turn } from "@academorix/api";

/*
 * ACA-2616 on the phone, pure for the tests: an answer the server stopped after some text (a
 * provider error mid-answer). The text stays in the answer panel, read-only (no thumbs, no Share:
 * it is not a finished answer), and the danger notice "The answer stopped." under it carries Try
 * again, with the sheet's own rules: the last turn only, never after a budget stop (the same
 * question would spend a credit and stop again). A refusal of the files keeps its own notice.
 */
export interface StoppedAnswer {
  /** The text written before the stream stopped. */
  partial: string;
  /** Try again sits in the notice (and not in the row under the turn). */
  retry: boolean;
}

/** `null` when the turn did not stop after some text: the sheet shows it as before. */
export function stoppedAnswer(turn: Turn, last: boolean): StoppedAnswer | null {
  const partial = partialAnswer(turn);
  if (!partial) return null;
  return { partial, retry: last && !turn.promptRefused && turn.failure !== "budget" };
}
