/*
 * Saved conversation titles (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.7). A new thread is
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
  ru: "Новый диалог",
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

// --- titles on the small model (item 8) ----------------------------------------------------------

/** The engine capability a model-written title is metered as (a step of the same question). */
export const TITLE_CAPABILITY = "assistant.title";
/** A model title is short: at most this many characters (the column takes 80). */
export const MODEL_TITLE_MAX = 60;
/** The answer text the title step may read (the question and answer were already sent). */
const ANSWER_FOR_TITLE = 600;

const TITLE_LANGUAGE: Record<string, string> = {
  en: "English",
  ar: "Modern Standard Arabic",
  ru: "Russian",
};

/**
 * Whether a new conversation gets a model-written title after its first answer: only while the
 * operator's `ai.routing.smallModel` flag is on, only for a thread this question created, and
 * only when the question has a model step left (the title is a step of the same question, so it
 * costs no extra credit and stays inside the question's budget). Otherwise no call is made and
 * the first-question title stays.
 */
export function wantsModelTitle(o: {
  routingOn: boolean;
  newThread: boolean;
  stepsUsed: number;
  maxSteps: number;
}): boolean {
  return o.routingOn && o.newThread && o.stepsUsed < o.maxSteps;
}

/** The title step's instructions and input (text only; nothing the question didn't already send). */
export function titleRequest(
  question: string,
  answer: string,
  locale: string,
): { system: string; user: string } {
  return {
    system: [
      "You name saved conversations in a sports academy's app.",
      `Reply with a title of 2 to 6 words in ${TITLE_LANGUAGE[locale] ?? TITLE_LANGUAGE.en}: no quotes, no full stop, no names of children, nothing else.`,
      "Never mention health, injuries or safeguarding.",
    ].join("\n"),
    user: `Question: ${cleanTitle(question)}\nAnswer: ${cleanTitle(answer).slice(0, ANSWER_FOR_TITLE)}`,
  };
}

/**
 * The model's title, cleaned: one line, quotes and a trailing full stop removed, at most 60
 * characters. Null (keep the first-question title) when it is empty, too long to be a title,
 * looks like markup or holds special-category words.
 */
export function modelTitle(text: string, special: (t: string) => boolean): string | null {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const t = cleanTitle(firstLine)
    .replace(/^["'“”«»„]+|["'“”«»„]+$/g, "")
    .replace(/^(title|العنوان|название)\s*:\s*/i, "")
    .replace(/[.。]+$/, "")
    .trim();
  if (!t || [...t].length > MODEL_TITLE_MAX) return null;
  if (/[<>{}[\]`*#|]/.test(t)) return null;
  if (special(t)) return null;
  return t;
}
