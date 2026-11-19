import type { FrameWords, NewEmailLocale } from "./i18n";
import type { OneTimeCodeWords } from "./emails/one-time-code";

/*
 * THE TABLE WAVE 9 FILLS: the words of the mail frame and of the one-time-code mail in the twelve
 * languages that join English, Arabic and Russian (owner, 16 Nov 2026: fifteen languages). Until a
 * word is written here the mail reads English in that language's direction (Urdu and Persian right
 * to left): `withBeta` (i18n.ts) puts a language's words over English's, one word at a time.
 *
 * How to fill it: add the words under the language's code, in the glossary's voice for that language
 * (NOTES lang15/glossary.json: `hi` आप, `de` Sie, `fr` vous ...), the same placeholders as the English
 * (a function takes the same arguments), Latin digits, the brand mark `ACADEMORIX` and the word
 * Academorix unchanged. A language not yet read by a native reader is Beta; its mail says nothing
 * about that (the owner's rule: no Beta mark outside the editor). Medical, safeguarding, consent and
 * payment wording is read first by the native reader.
 *
 * Other templates (receipts, invites, notices ...) stay English, Arabic and Russian by hand; to add
 * a language to one, wrap its table with `withBeta` as the one-time-code mail does and add its words
 * here.
 */

/** The frame (header, footer, signature) in each new language. */
export const FRAME_WORDS_BETA: Partial<Record<NewEmailLocale, Partial<FrameWords>>> = {
  hi: {},
  ur: {},
  bn: {},
  ml: {},
  fil: {},
  fa: {},
  "zh-Hans": {},
  fr: {},
  es: {},
  "pt-BR": {},
  de: {},
  tr: {},
};

/** The one-time-code mail (subject, first line, body, notes) in each new language. */
export const ONE_TIME_CODE_WORDS_BETA: Partial<Record<NewEmailLocale, Partial<OneTimeCodeWords>>> =
  {
    hi: {},
    ur: {},
    bn: {},
    ml: {},
    fil: {},
    fa: {},
    "zh-Hans": {},
    fr: {},
    es: {},
    "pt-BR": {},
    de: {},
    tr: {},
  };
