/**
 * How the Apps store reads a word before it compares it (ACA-2603, wave a3): the same folding is
 * applied to what a person types and to every word the search index holds, so the two always meet.
 * Pure text in, text out: no catalogue, no browser, nothing that differs between the server and
 * the visitor's device.
 *
 * Latin: case and accents are ignored ("Odoo", "odoo", "ODOO"; "Résumé" is "resume"), punctuation
 * is a space ("tawk.to", "Tawk-to" and "tawk to" are one word group).
 *
 * Arabic (the store is written in English and Arabic, and a person may type either in either):
 *   - the diacritics (tashkeel: fatha, damma, kasra, shadda, sukun, tanwin, dagger alef) and the
 *     tatweel stretch are dropped: "مَدْفُوعَات" is "مدفوعات", "مـدفـوعـات" too;
 *   - the alef forms fold to a bare alef (أ إ آ ٱ → ا), hamza carried by waw or ya folds to the
 *     bare letter (ؤ → و, ئ → ي) and a lone hamza is dropped;
 *   - ta marbuta and ha are one letter (ة → ه), alef maqsura and ya are one letter (ى → ي);
 *   - the letters a Persian or Urdu keyboard types for the same sounds fold too (ی ے → ي, ک گ → ك,
 *     ھ ہ → ه, پ → ب, چ → ج, ڤ → ف), which is how loan words such as "فيسبوك" are often typed;
 *   - Arabic-Indic and Persian digits become 0-9;
 *   - the definite article and the one-letter prefixes before it (ال، وال، بال، كال، فال، لل) are
 *     taken off a word of five letters or more, so "التقويم" meets "تقويم".
 *
 * Presentation forms and ligatures (ﻻ, ﷲ, full-width Latin) are expanded first (NFKC).
 */

/** Zero-width and direction marks, soft hyphen, byte order mark: never part of a word. */
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;
/** Every combining mark: Latin accents, Arabic tashkeel, dagger alef and the hamza above or below. */
const MARKS = /\p{M}/gu;
const TATWEEL = /ـ/gu;
/** Anything that is not a letter or a digit separates words. */
const NOT_WORD = /[^\p{L}\p{N}]+/gu;
const DIGITS = /[٠-٩۰-۹]/gu;

/** One-for-one letter folds (what a decomposition leaves, and the Persian and Urdu look-alikes). */
const LETTER_FOLD: Readonly<Record<string, string>> = {
  ٱ: "ا", // ٱ alef wasla → ا
  ى: "ي", // ى alef maqsura → ي
  ی: "ي", // ی Persian ya → ي
  ے: "ي", // ے yeh barree → ي
  ة: "ه", // ة ta marbuta → ه
  ۃ: "ه", // ۃ ta marbuta goal → ه
  ۀ: "ه", // ۀ → ه
  ھ: "ه", // ھ do-chashmi he → ه
  ہ: "ه", // ہ heh goal → ه
  ک: "ك", // ک Persian kaf → ك
  گ: "ك", // گ gaf → ك
  ڤ: "ف", // ڤ veh → ف
  پ: "ب", // پ peh → ب
  چ: "ج", // چ tcheh → ج
  ء: "", // ء lone hamza: dropped
};
const LETTER_FOLD_RE = /[ٱىیےةۃۀھہکگڤپچء]/gu;

const ARABIC_WORD = /^[؀-ۿ]+$/u;
/** Longest first: "وال" before "ال". A prefix comes off only while three letters or more remain. */
const ARTICLES: readonly string[] = ["وال", "بال", "كال", "فال", "لل", "ال"];
const MIN_AFTER_ARTICLE = 3;
/** Words shorter than this keep their first letters (the article is only taken off a long word). */
const MIN_WORD_FOR_ARTICLE = 5;

/** The most words and the longest word a query is read to (a longer one is cut, never refused). */
export const MAX_QUERY_TOKENS = 6;
export const MAX_TOKEN_LENGTH = 40;
/** The longest query text kept for display and for prefilling the request dialog. */
export const MAX_QUERY_DISPLAY = 80;

/** Letters of one script folded to their search form, words separated by one space. */
export function foldText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .normalize("NFD")
    .replace(MARKS, "")
    .replace(TATWEEL, "")
    .replace(DIGITS, (d) => String((d.charCodeAt(0) - 0x660) % 0x10))
    .replace(LETTER_FOLD_RE, (c) => LETTER_FOLD[c] ?? c)
    .toLowerCase()
    .replace(NOT_WORD, " ")
    .trim();
}

/**
 * One word without its Arabic article (only a long Arabic word has one taken off). It is taken off
 * again while another one follows ("الإلكترونية" and "إلكترونية" are one word), so folding a folded
 * word never changes it.
 */
export function stripArticle(word: string): string {
  if (word.length < MIN_WORD_FOR_ARTICLE || !ARABIC_WORD.test(word)) return word;
  for (const prefix of ARTICLES) {
    if (word.startsWith(prefix) && word.length - prefix.length >= MIN_AFTER_ARTICLE)
      return stripArticle(word.slice(prefix.length));
  }
  return word;
}

/** The words of a text as the search compares them. */
export function searchTokens(raw: string): string[] {
  const folded = foldText(raw);
  if (folded === "") return [];
  return folded
    .split(" ")
    .slice(0, MAX_QUERY_TOKENS * 4)
    .map((w) => stripArticle(w.slice(0, MAX_TOKEN_LENGTH)))
    .filter((w) => w !== "");
}

/** A text in its search form: its words, folded, one space between them. */
export const normaliseSearch = (raw: string): string => searchTokens(raw).join(" ");

/** The same text without any space ("uae pass" and "uaepass", "whats app" and "whatsapp" meet). */
export const compactSearch = (norm: string): string => norm.replaceAll(" ", "");

/**
 * What a person typed, cleaned for showing back and for prefilling the request dialog: control
 * and invisible characters removed, runs of white space made one space, trimmed, at most
 * `MAX_QUERY_DISPLAY` characters. Case, script and spelling are kept.
 */
export function cleanQueryText(raw: string): string {
  const spaced = raw
    .replace(INVISIBLE, "")
    .replace(/\s+/gu, " ")
    .replace(/[\p{Cc}\p{Cs}]/gu, "")
    .trim();
  return [...spaced].slice(0, MAX_QUERY_DISPLAY).join("").trim();
}

/**
 * The edit distance between two words when it is at most `max` (an adjacent swap counts as one
 * edit), else `max + 1`. Small words only: the search never compares a long text this way.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i += 1) {
    const row: number[] = [];
    for (let j = 0; j <= b.length; j += 1) {
      if (i === 0) row.push(j);
      else if (j === 0) row.push(i);
      else {
        const same = a[i - 1] === b[j - 1] ? 0 : 1;
        let best = Math.min(
          (rows[i - 1]?.[j] ?? 0) + 1,
          (row[j - 1] ?? 0) + 1,
          (rows[i - 1]?.[j - 1] ?? 0) + same,
        );
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
          best = Math.min(best, (rows[i - 2]?.[j - 2] ?? 0) + 1);
        row.push(best);
      }
    }
    rows.push(row);
  }
  return Math.min(rows[a.length]?.[b.length] ?? max + 1, max + 1);
}
