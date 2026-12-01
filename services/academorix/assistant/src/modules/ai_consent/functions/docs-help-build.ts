import {
  helpArticleLines,
  type HelpArticle,
  type HelpLocale,
} from "../../help/functions/help-corpus-build.function";

/*
 * The Help Centre Assistant's corpus (ACA-2732), the pure build part: one entry per public Help
 * Centre article (apps/academorix/docs/src/content/docs, help.academorix.com) with its page address, so every
 * answer can name the pages it came from. Built from the same `HelpArticle`s as the help corpus
 * (services/scripts/help-articles.ts leaves out every article with `assistant: false`, and an
 * Arabic or Russian article joins only once it has its own file) and kept by the same filters
 * (`helpArticleLines`: no special-category words, no email address, no {placeholder}). Public
 * product help only: never an academy record, a person or a tenant id.
 *
 * services/scripts/help-corpus-gen.ts writes generated/docs-help-corpus.ts with the help corpus;
 * docs-help-corpus.test.ts fails when that file is stale. No Encore.
 */

/** One Help Centre article as the Assistant may read it. */
export interface DocsHelpArticle {
  /** The page on the Help Centre without host and language: "/getting-started/owners", "/" for the home. */
  path: string;
  title: string;
  /** The article as plain lines (its description, then its body), filtered; at most DOCS_ARTICLE_MAX characters. */
  text: string;
}

/** The most characters of one article the Assistant reads (whole lines; the rest is left out). */
export const DOCS_ARTICLE_MAX = 6_000;

/**
 * The page path of an article address (`https://help.academorix.com/en/getting-started/owners` →
 * `/getting-started/owners`; the language home → `/`). Null for anything that is not a Help Centre
 * page address in one of the three languages.
 */
export function articlePath(url: string): string | null {
  const m = /^https:\/\/[a-z0-9.-]+\/(?:en|ar|ru)((?:\/[A-Za-z0-9_-]+)*)\/?$/.exec(url);
  if (!m) return null;
  return m[1] ? m[1] : "/";
}

/** Whole lines up to `max` characters (joined by newlines); a first line longer than `max` is cut. */
function upTo(lines: readonly string[], max: number): string {
  const out: string[] = [];
  let size = 0;
  for (const line of lines) {
    const next = size + (out.length ? 1 : 0) + line.length;
    if (next > max) {
      if (!out.length) out.push(line.slice(0, max));
      break;
    }
    out.push(line);
    size = next;
  }
  return out.join("\n");
}

/** One article as the Assistant reads it, or null when the filters leave nothing (or no page address). */
export function docsHelpArticle(
  article: HelpArticle,
  exclude: (text: string) => boolean = () => false,
): DocsHelpArticle | null {
  const path = articlePath(article.url);
  if (!path) return null;
  const kept = helpArticleLines(article, exclude);
  if (!kept) return null;
  const text = upTo(kept.lines, DOCS_ARTICLE_MAX);
  return text ? { path, title: kept.title, text } : null;
}

/**
 * Every kept article of each language, in the Help Centre's reading order. `optedOut` holds the
 * pages with `assistant: false` in any language file (help-articles.ts `assistantOptOuts`): they
 * stay out of every language.
 */
export function buildDocsHelpCorpus(
  articles: Readonly<Record<HelpLocale, readonly HelpArticle[]>>,
  exclude: (text: string) => boolean = () => false,
  optedOut: ReadonlySet<string> = new Set(),
): Record<HelpLocale, DocsHelpArticle[]> {
  const of = (list: readonly HelpArticle[]) =>
    list.flatMap((a) => {
      const kept = docsHelpArticle(a, exclude);
      return kept && !optedOut.has(kept.path) ? [kept] : [];
    });
  return { en: of(articles.en), ar: of(articles.ar), ru: of(articles.ru) };
}
