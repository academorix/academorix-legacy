/**
 * @file pending-review.ts
 * @description The neutral "translation pending review" line (ACA-2987, CTO 1 Dec 2026). A legal
 * or consent text whose translation no counsel or native reader has signed off is left out of
 * that catalogue (`check.config.json` `legalTexts`), so the reader sees the approved English
 * through the translator's ordinary fallback (`t.langOf` reports it). A screen that shows such a
 * text adds this line under it, in the reader's own language, so the English reads as deliberate.
 */
import type { Translate } from "./translator";

/** The catalogue key of the line, translated in every catalogue. */
export const TRANSLATION_PENDING_REVIEW_KEY = "common.translationPendingReview";

/** The line's English, used when a catalogue lacks the key too. */
export const TRANSLATION_PENDING_REVIEW_EN =
  "Translation pending review. Shown in English until it is approved.";

/**
 * The pending line, translated, when any of `keys` shows the fallback (approved) language in the
 * active one; null when every key shows the reader's own language (English, Arabic, a reviewed
 * translation, an override).
 *
 * @param t - the active translator (`useI18n().t`).
 * @param keys - the legal or consent keys the screen shows.
 * @returns the line to show under the text, or null.
 */
export function pendingReviewLine(
  t: Pick<Translate, "langOf" | "dynamic">,
  keys: readonly string[],
): string | null {
  if (!keys.some((key) => t.langOf(key) !== null)) return null;
  return t.dynamic(TRANSLATION_PENDING_REVIEW_KEY, TRANSLATION_PENDING_REVIEW_EN);
}
