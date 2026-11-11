/*
 * Saved conversation titles (docs/plans/ai-assistant-phases-2026-11-11.md §2.7). A new thread is
 * titled with its first question's first 60 characters (whitespace collapsed, cut at a word when
 * one ends near the limit); the owner may rename it (1–80 characters). A question that was
 * refused (special-category words) never becomes a title: the thread gets the neutral one. Pure.
 */

export const QUESTION_TITLE_MAX = 60;
export const THREAD_TITLE_MAX = 80;

/** The neutral title (a refused first question, or nothing usable). ar / ru are DRAFT for native read. */
export const NEW_CHAT: Record<string, string> = {
  en: "New chat",
  // DRAFT for native read
  ar: "محادثة جديدة",
  // DRAFT for native read
  ru: "Новый чат",
};

const neutral = (locale: string) => NEW_CHAT[locale] ?? NEW_CHAT.en!;

/** Collapse whitespace and control characters to single spaces. */
export const cleanTitle = (s: string): string =>
  [...s]
    .map((c) => {
      const n = c.codePointAt(0)!;
      return n < 0x20 || n === 0x7f ? " " : c;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** The title a question gives a new thread: never empty, at most 60 characters. */
export function threadTitle(question: string, locale: string): string {
  const q = cleanTitle(question);
  if (!q) return neutral(locale);
  const chars = [...q];
  if (chars.length <= QUESTION_TITLE_MAX) return q;
  // One character is kept for the ellipsis, so the title stays within 60.
  const cut = chars.slice(0, QUESTION_TITLE_MAX - 1).join("");
  const space = cut.lastIndexOf(" ");
  // Cut at the last word boundary when it keeps most of the text; else at the limit.
  const head = space >= QUESTION_TITLE_MAX * 0.6 ? cut.slice(0, space) : cut;
  return `${head.trimEnd()}…`;
}
