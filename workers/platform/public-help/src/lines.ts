/**
 * The fixed lines the Worker answers with when no model answers (a health or safeguarding
 * question, nothing found, a cap reached). Each reply also carries a `code`, so the widget shows
 * its own catalogue string (`ai.widget.*`) in all fifteen languages; these texts are the fallback.
 * English, Arabic and Russian are the Encore path's lines (public-help-rule.ts); other locales
 * read English until the widget catalogue lands (S2a).
 */

import type { PublicLocale } from "./locales.ts";

/** Why the Worker answered without a model. */
export type LocalCode = "cant_help" | "no_answer";

const LINES: Readonly<Record<LocalCode, Partial<Record<PublicLocale, string>> & { en: string }>> = {
  cant_help: {
    en: "This help chat can't answer questions about health, injuries or safeguarding. Please contact your academy directly.",
    // DRAFT for native read (the Encore path's line)
    ar: "لا يمكن لهذه المحادثة الإجابة عن أسئلة الصحة أو الإصابات أو حماية الأطفال. يُرجى التواصل مع أكاديميتك مباشرةً.",
    // DRAFT for native read (the Encore path's line)
    ru: "Этот чат помощи не отвечает на вопросы о здоровье, травмах или защите детей. Пожалуйста, свяжитесь с вашей академией напрямую.",
  },
  no_answer: {
    en: "I couldn't find that on our public pages. Please use the contact page or book a demo.",
  },
};

/** The fixed line for `code` in `locale`, English when there is none yet. */
export function localLine(code: LocalCode, locale: PublicLocale): string {
  return LINES[code][locale] ?? LINES[code].en;
}
