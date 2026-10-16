/**
 * Translation helpers for the announcement send flow.
 * Pure functions, no React.
 */

export interface TranslationDraft {
  title: string;
  body: string;
}

export type TranslationStatus = "empty" | "partial" | "complete";

/**
 * Returns the status of a translation: empty (both blank), partial (only one filled),
 * or complete (both filled). Whitespace-only counts as empty.
 */
export function translationStatus(draft: TranslationDraft): TranslationStatus {
  const hasTitle = draft.title.trim().length > 0;
  const hasBody = draft.body.trim().length > 0;

  if (hasTitle && hasBody) return "complete";
  if (hasTitle || hasBody) return "partial";
  return "empty";
}

/**
 * Cleans translations for the payload: returns only locales where BOTH title and body
 * are non-empty after trim. Partial translations are omitted. Returns undefined when
 * empty (the API omits the key; default title/body are the fallback).
 */
export function cleanTranslations(
  translations: Partial<Record<"ar" | "ru", TranslationDraft>>,
): Partial<Record<"ar" | "ru", { title: string; body: string }>> | undefined {
  const result: Partial<Record<"ar" | "ru", { title: string; body: string }>> = {};

  for (const locale of ["ar", "ru"] as const) {
    const draft = translations[locale];
    if (!draft) continue;

    const title = draft.title.trim();
    const body = draft.body.trim();

    if (title && body) {
      result[locale] = { title, body };
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Returns which locales have complete translations, for the review summary.
 */
export function includedLocales(
  translations: Partial<Record<"ar" | "ru", TranslationDraft>>,
): ("ar" | "ru")[] {
  const result: ("ar" | "ru")[] = [];

  for (const locale of ["ar", "ru"] as const) {
    const draft = translations[locale];
    if (draft && translationStatus(draft) === "complete") {
      result.push(locale);
    }
  }

  return result;
}
