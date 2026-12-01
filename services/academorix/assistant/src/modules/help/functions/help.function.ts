import { HELP_CORPUS } from "../../assistant/generated/help-corpus";
import { HELP_LOCALES, looksLikeHowTo, type HelpLocale } from "./help-corpus-build.function";
import {
  buildHelpIndex,
  retrieveHelp,
  splitHelpCorpus,
  type HelpIndex,
} from "../../ai_consent/functions/help-retrieval";

/*
 * Help answers (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 7): the chat agent sends the
 * public help as the engine's reference block when the academy's `ai.helpDocs` flag is on and the
 * question asks how to use the app. Since ACA-2879 that block is only the help sections relevant to
 * the question (help-retrieval.ts), within a token budget, never the whole corpus. Flag off:
 * nothing is added and the steps are exactly as before. Pure apart from the per-language index,
 * built once on first use.
 */

export const HELP_FLAG = "ai.helpDocs";

/** Whether this question gets the help block. */
export const wantsHelp = (flagOn: boolean, question: string): boolean =>
  flagOn && looksLikeHowTo(question);

/** The person's help language: theirs when the corpus has it, English for any other. */
export const helpLocale = (locale: string): HelpLocale =>
  (HELP_LOCALES as readonly string[]).includes(locale) ? (locale as HelpLocale) : "en";

/**
 * A language's whole help corpus (English when the locale has none). The owner desk's
 * `help_search` tool (agent/tools/owner-desk.ts, ai-day1) scores its sections itself and keeps
 * only the best few (owner-desk-rule.ts `helpFacts`), so it never reaches a prompt whole.
 */
export function helpCorpus(locale: string): string {
  return HELP_CORPUS[helpLocale(locale)];
}

const indexes = new Map<HelpLocale, HelpIndex>();

/** A language's help index (built from the generated corpus on first use, then kept). */
export function helpIndex(locale: string): HelpIndex {
  const l = helpLocale(locale);
  let index = indexes.get(l);
  if (!index) {
    index = buildHelpIndex(splitHelpCorpus(HELP_CORPUS[l]));
    indexes.set(l, index);
  }
  return index;
}

/**
 * The help that goes with one question: the sections of the person's language relevant to it,
 * best first, each whole, within the token budget (help-retrieval.ts); null when there is none.
 * The same question always gets the same text, so every step of it reuses the engine's cache.
 */
export function helpContext(locale: string, question: string): string | null {
  return retrieveHelp(helpIndex(locale), question).text;
}
