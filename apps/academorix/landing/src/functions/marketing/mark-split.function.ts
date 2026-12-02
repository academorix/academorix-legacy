/**
 * Where a title's marked words start and end, so a mark never parts an Arabic letter from its word
 * (ACA-2822).
 *
 * A title's `titleMark` (the words on the lime slab, or in the mark colour) is a substring of the
 * title. In Arabic a one-letter prefix (و، ب، ل، ف، ك) or the article ال is written on the word it
 * belongs to, and a suffix (ها، هم …) too, so a translated mark can start or end inside a word:
 * "كل إضافة، بسعر واحد صريح" marked "سعر واحد صريح" left the ب outside the slab. The slab is an
 * inline block on a right-to-left page (src/styles/land/rtl.css), so a line could break between the
 * prefix and its word ("ب / سعر", "و" alone at a line end), and the letters lost their joining
 * across the block's edge. Here a mark that starts or ends inside an Arabic word takes the whole
 * word; Latin marks and marks on word edges are kept as written.
 * Dependency-free.
 */

/** An Arabic letter or a mark on one (harakat, shadda: script Inherited), or the tatweel. */
const AR_LETTER = /^(?:\p{M}|ـ|(?=\p{Script=Arabic})\p{L})$/u;

const isArabicLetter = (c: string | undefined): boolean => c !== undefined && AR_LETTER.test(c);

/** A title cut around its marked words. */
export interface MarkSplit {
  /** The words before the mark. */
  before: string;
  /** The marked words, widened to whole Arabic words. */
  mark: string;
  /** The words after the mark. */
  after: string;
}

/**
 * Cuts `title` around the first occurrence of `mark`, widened to whole words where the mark starts or
 * ends inside an Arabic word. `null` when there is no mark or the title does not hold it.
 */
export function splitMark(title: string, mark?: string): MarkSplit | null {
  if (!mark) return null;
  let start = title.indexOf(mark);
  if (start < 0) return null;
  let end = start + mark.length;
  if (isArabicLetter(mark[0])) while (start > 0 && isArabicLetter(title[start - 1])) start--;
  if (isArabicLetter(mark.at(-1))) while (end < title.length && isArabicLetter(title[end])) end++;
  return { before: title.slice(0, start), mark: title.slice(start, end), after: title.slice(end) };
}
