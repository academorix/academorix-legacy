import {
  HELP_CORPUS_MAX,
  HELP_SECTION_SEPARATOR,
} from "../../help/functions/help-corpus-build.function";

/*
 * Help retrieval (ACA-2879), the pure part: a how-to question gets only the help sections
 * relevant to it, never the whole corpus. The corpus (generated/help-corpus.ts) keeps every help
 * page and every Help Centre article whole, with no size cut; `splitHelpCorpus` takes it apart into
 * its sections, `buildHelpIndex` indexes them once per language, and `retrieveHelp` ranks them for
 * one question with BM25 (title words count three times) and sends the best ones, each whole, until
 * HELP_TOKEN_BUDGET is spent. So an article low in HELP_ARTICLE_PRIORITY, or one that grows, is
 * still found when it is the answer.
 *
 * Local and cheap: no model call, no embedding service, no network; the words are folded the same
 * way for English, Arabic and Russian (case, Arabic marks and letter forms, a light stemmer per
 * script). Public product help only goes in and out: the question is only read, never stored here.
 *
 * Rules:
 * - a section goes whole or not at all (never sliced);
 * - the best section always goes, even when it alone is over the budget (no article is dropped for
 *   its size), unless it is over the engine's HELP_CORPUS_MAX, which help-corpus.test.ts keeps far
 *   away;
 * - after it, a section that does not fit the rest of the budget is skipped and a smaller relevant
 *   one may still go; at most HELP_MAX_SECTIONS sections; a section scoring under
 *   HELP_MIN_RELATIVE_SCORE of the best one is noise and stays out;
 * - a question that matches no section (only stop words, or nothing in the help) gets the head of
 *   the corpus's articles in priority order (the Help Centre's Popular list first), then its other
 *   sections, within the same budget: the old behaviour, at a fraction of the size.
 */

/** The most help one question sends, in estimated tokens (the old whole corpus was ~30 000). */
export const HELP_TOKEN_BUDGET = 8_000;

/** At most this many sections go with one question. */
export const HELP_MAX_SECTIONS = 8;

/** A section scoring under this share of the best one's score is left out. */
export const HELP_MIN_RELATIVE_SCORE = 0.2;

/** Title words count this many times (a section about the question names it in its title). */
const TITLE_WEIGHT = 3;

/** BM25 constants (the usual ones). */
const K1 = 1.2;
const B = 0.75;

/** The line every Help Centre article ends with (help-corpus-build.ts `helpArticleSection`). */
const ARTICLE_LINE = "Help Centre article: ";

/**
 * A rough token count for the budget: about four characters a token for Latin text, two for
 * Arabic or Cyrillic (which tokenizers split finer). An estimate that errs high, never a bill.
 */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if ((ch.codePointAt(0) ?? 0) < 128) ascii += 1;
    else other += 1;
  }
  return Math.ceil(ascii / 4 + other / 2);
}

/** The corpus's sections in order (each starts with `## `; they are separated by a blank line). */
export function splitHelpCorpus(corpus: string): string[] {
  return corpus
    .split(HELP_SECTION_SEPARATOR)
    .map((s) => s.trim())
    .filter((s) => s.startsWith("## "));
}

// --- words --------------------------------------------------------------------------------------

const STOP = new Set(
  [
    // English
    "a an the and or of to in on for with is are be am was were been being can could do does did",
    "i me my we our us you your it its this that these those there their them they he she his her",
    "how what where when which who whom why from by at as if not no yes so than then also just",
    "will would should shall may might must have has had get got use using about into out up off",
    "any all some more most each other such only own same very want need please there here",
    "academorix",
    // Arabic (folded: see `fold`)
    "في من علي الي عن مع هل كيف اين ما ماذا لماذا متي انا انت انتم نحن هو هي هم هذا هذه ذلك تلك",
    "التي الذي الذين ان او ثم لا نعم كل اي يمكن يمكنني يمكننا اريد لدي عند قد لقد كان كانت",
    // Russian (folded: ё is е)
    "и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее",
    "мне было вот от меня еще нет о об из ему когда даже ну ли если уже или ни быть был него до",
    "вас вам там потом себя ей может они тут где есть надо ней для мы тебя их чем была сам чтобы",
    "без чего раз тоже себе под будет тогда кто этот того потому этого какой ним здесь этом мой",
    "тем сейчас были куда зачем всех можно при мой моя мои мою свой свою свои эти это эту этой",
    "через про нас них какая много как мне нужно хочу",
  ]
    .join(" ")
    .split(" "),
);

/** Case, Unicode form, Arabic marks / tatweel and letter variants, Russian ё. */
function fold(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ё/g, "е");
}

function stemEnglish(w: string): string {
  let s = w;
  if (s.length > 4 && s.endsWith("ies")) s = `${s.slice(0, -3)}y`;
  else if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 4 && /(ss|x|z|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  // "invite" / "invited" / "inviting" / "invites" meet at "invit".
  if (s.length > 4 && s.endsWith("e")) s = s.slice(0, -1);
  return s;
}

const AR_PREFIXES = ["وال", "بال", "كال", "فال", "لل", "ال"];
const AR_SUFFIXES = ["ات", "ون", "ين", "ها", "ه"];

function stemArabic(w: string): string {
  let s = w;
  const p = AR_PREFIXES.find((x) => s.startsWith(x) && s.length - x.length >= 3);
  if (p) s = s.slice(p.length);
  const q = AR_SUFFIXES.find((x) => s.endsWith(x) && s.length - x.length >= 3);
  if (q) s = s.slice(0, -q.length);
  return s;
}

const RU_ENDINGS = [
  "ениями",
  "ения",
  "ение",
  "иями",
  "ями",
  "ами",
  "ией",
  "ого",
  "его",
  "ому",
  "ему",
  "ыми",
  "ими",
  "ться",
  "тся",
  "ить",
  "ать",
  "ять",
  "еть",
  "ых",
  "их",
  "ой",
  "ей",
  "ий",
  "ый",
  "ая",
  "яя",
  "ое",
  "ее",
  "ую",
  "юю",
  "ов",
  "ев",
  "ам",
  "ям",
  "ах",
  "ях",
  "ом",
  "ем",
  "ию",
  "ия",
  "ие",
  "ть",
  "а",
  "я",
  "ы",
  "и",
  "у",
  "ю",
  "е",
  "о",
  "ь",
];

function stemRussian(w: string): string {
  const e = RU_ENDINGS.find((x) => w.endsWith(x) && w.length - x.length >= 3);
  return e ? w.slice(0, -e.length) : w;
}

function stem(w: string): string {
  if (/[a-z]/.test(w)) return stemEnglish(w);
  if (/[؀-ۿ]/.test(w)) return stemArabic(w);
  if (/[а-я]/.test(w)) return stemRussian(w);
  return w;
}

/** A text's search terms: folded words of two letters or more, stop words out, stemmed. */
export function helpTerms(text: string): string[] {
  const out: string[] = [];
  for (const word of fold(text).match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (word.length < 2 || STOP.has(word)) continue;
    const t = stem(word);
    if (t.length >= 2 && !STOP.has(t)) out.push(t);
  }
  return out;
}

// --- the index ----------------------------------------------------------------------------------

/** One corpus section as indexed. */
export interface HelpSection {
  /** The `## ` title line's text. */
  title: string;
  /** The whole section, as it goes to the engine. */
  text: string;
  /** Its place in the corpus (ties and the no-match order). */
  order: number;
  /** A Help Centre article (not an in-product page or the form fields). */
  article: boolean;
  /** Estimated tokens (`estimateTokens`). */
  tokens: number;
}

/** A language's sections with their term counts, built once (`buildHelpIndex`). */
export interface HelpIndex {
  sections: readonly HelpSection[];
  /** Per section: term → weighted count (title words count TITLE_WEIGHT times). */
  counts: readonly ReadonlyMap<string, number>[];
  /** Per section: the weighted term count. */
  lengths: readonly number[];
  /** Term → how many sections hold it. */
  frequency: ReadonlyMap<string, number>;
  averageLength: number;
}

/** Index a corpus's sections (`splitHelpCorpus`). Pure; the caller keeps it per language. */
export function buildHelpIndex(sections: readonly string[]): HelpIndex {
  const out: HelpSection[] = [];
  const counts: Map<string, number>[] = [];
  const lengths: number[] = [];
  const frequency = new Map<string, number>();
  sections.forEach((text, order) => {
    const [first = "", ...rest] = text.split("\n");
    const title = first.replace(/^##\s+/, "");
    const c = new Map<string, number>();
    const add = (t: string, n: number) => c.set(t, (c.get(t) ?? 0) + n);
    for (const t of helpTerms(title)) add(t, TITLE_WEIGHT);
    for (const t of helpTerms(rest.join("\n"))) add(t, 1);
    for (const t of c.keys()) frequency.set(t, (frequency.get(t) ?? 0) + 1);
    let length = 0;
    for (const n of c.values()) length += n;
    out.push({
      title,
      text,
      order,
      article: rest.some((line) => line.startsWith(ARTICLE_LINE)),
      tokens: estimateTokens(text),
    });
    counts.push(c);
    lengths.push(length);
  });
  const total = lengths.reduce((a, b) => a + b, 0);
  return {
    sections: out,
    counts,
    lengths,
    frequency,
    averageLength: out.length ? total / out.length : 0,
  };
}

/** Each section's BM25 score for a question (0 when it shares no term), in corpus order. */
export function scoreHelpSections(index: HelpIndex, question: string): number[] {
  const terms = [...new Set(helpTerms(question))];
  const n = index.sections.length;
  return index.sections.map((_, i) => {
    const counts = index.counts[i];
    const length = index.lengths[i] ?? 0;
    if (!counts) return 0;
    let score = 0;
    for (const t of terms) {
      const tf = counts.get(t) ?? 0;
      if (!tf) continue;
      const df = index.frequency.get(t) ?? 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      const norm = index.averageLength ? length / index.averageLength : 1;
      score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + B * norm));
    }
    return score;
  });
}

/** What one question gets (`retrieveHelp`). */
export interface HelpRetrieval {
  /** The chosen sections, best first, separated by a blank line; null when there is no help. */
  text: string | null;
  /** The chosen sections' titles, best first (for tests and logs: public help titles only). */
  titles: string[];
  /** Estimated tokens of `text`. */
  tokens: number;
  /** True when nothing matched and the head of the corpus went instead. */
  fallback: boolean;
}

export interface HelpRetrievalOptions {
  budget?: number;
  maxSections?: number;
}

/**
 * The help for one question: the relevant sections, best first, each whole, within the token
 * budget (the module comment has the rules). Pure.
 */
export function retrieveHelp(
  index: HelpIndex,
  question: string,
  { budget = HELP_TOKEN_BUDGET, maxSections = HELP_MAX_SECTIONS }: HelpRetrievalOptions = {},
): HelpRetrieval {
  const scores = scoreHelpSections(index, question);
  const best = Math.max(0, ...scores);
  const fallback = best <= 0;
  const ranked = fallback
    ? [...index.sections].sort((a, b) => Number(b.article) - Number(a.article) || a.order - b.order)
    : index.sections
        .filter((s) => (scores[s.order] ?? 0) >= best * HELP_MIN_RELATIVE_SCORE)
        .sort((a, b) => (scores[b.order] ?? 0) - (scores[a.order] ?? 0) || a.order - b.order);
  const picked: HelpSection[] = [];
  let tokens = 0;
  for (const s of ranked) {
    if (picked.length >= maxSections) break;
    if (s.text.length > HELP_CORPUS_MAX) continue;
    // The best match always goes whole, even over the budget; the rest only while they fit.
    if (picked.length > 0 && tokens + s.tokens > budget) continue;
    if (picked.length === 0 && fallback && s.tokens > budget) continue;
    picked.push(s);
    tokens += s.tokens;
  }
  return {
    text: picked.length ? picked.map((s) => s.text).join(HELP_SECTION_SEPARATOR) : null,
    titles: picked.map((s) => s.title),
    tokens,
    fallback,
  };
}
