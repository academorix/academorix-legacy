import { HELP_CORPUS } from "../../assistant/generated/help-corpus";
import { HELP_LOCALES, looksLikeHowTo, type HelpLocale } from "./help-corpus-build.function";

/*
 * Help answers (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 7): the chat agent sends the
 * public help corpus as the engine's cached reference block when the academy's `ai.helpDocs`
 * flag is on and the question asks how to use the app. Flag off: nothing is added and the steps
 * are exactly as before. Pure.
 */

export const HELP_FLAG = "ai.helpDocs";

/** Whether this question gets the help block. */
export const wantsHelp = (flagOn: boolean, question: string): boolean =>
  flagOn && looksLikeHowTo(question);

/** The help corpus for a locale (English when the locale has none). */
export function helpCorpus(locale: string): string {
  const l = (HELP_LOCALES as readonly string[]).includes(locale) ? (locale as HelpLocale) : "en";
  return HELP_CORPUS[l];
}
