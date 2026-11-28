/**
 * The demos' shared word helpers (ACA-2386): fill a copy template, count with a `Plural` in the
 * page's language, and read a fixture word (a name, a place, a date) in the language the copy was
 * read in. The words themselves come translated from the server (`copy.ts`); nothing here holds one.
 */
import { intlTag, type Locale } from "@/lib/i18n/locale";
import type { Plural } from "@/lib/marketing/content/ai-sidekick-owner";

/** `{key}` slots of a copy template filled from `values`; an unknown slot is left as written. */
export const fill = (text: string, values: Readonly<Record<string, string>>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);

/** Whole numbers with Latin digits in the page's language, and counted phrases in its plural forms. */
export function counting(locale: Locale) {
  const nf = new Intl.NumberFormat(intlTag(locale), { maximumFractionDigits: 0 });
  const rules = new Intl.PluralRules(intlTag(locale));
  const num = (n: number) => nf.format(n);
  /** `p`'s form for `n` ("{n} families" → "7 families"), the language's own form when it has one. */
  const count = (p: Plural, n: number) => fill(p[rules.select(n)] ?? p.other, { n: num(n) });
  return { num, count };
}

/** A fixture word in the copy's language (`words` maps the English to it); English when it has none. */
export const wordIn =
  (words: Readonly<Record<string, string>>) =>
  (en: string): string =>
    words[en] ?? en;
