/*
 * The help corpus (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 7, C9), the pure part: one
 * plain-text reference per language that the engine sends as a cached system block for how-to
 * questions, built from two public sources:
 *
 *   1. the in-product help text of one i18n catalog (`help.page.<id>.*`: title, overview, how-to
 *      steps, FAQ; and `help.field.<form>.<field>`), which the console's Help panel renders;
 *   2. the Help Centre articles (apps/academorix/help/src/content/docs/**.mdx, help.academorix.com): the MDX there
 *      is the single source of both the public site and these answers. An Arabic or Russian
 *      article joins its language's corpus only once it has its own `.ar.mdx` / `.ru.mdx` file.
 *
 * Public product help only: no academy records, no tenant data, no strings with an unfilled
 * {placeholder}, no email addresses. The marketing site's pages are page-builder documents
 * computed in TypeScript and are not part of it (yet).
 *
 * services/scripts/help-corpus-gen.ts writes generated/help-corpus.ts from the three catalogs and
 * the articles (services/scripts/help-articles.ts reads them); help-corpus.test.ts fails when that
 * file is stale.
 */

export const HELP_LOCALES = ["en", "ar", "ru"] as const;
export type HelpLocale = (typeof HELP_LOCALES)[number];

/** The engine takes at most 120 000 characters of reference text per step. */
export const HELP_CORPUS_MAX = 120_000;

const PLACEHOLDER = /\{[A-Za-z0-9_]+\}/;

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t && !PLACEHOLDER.test(t) ? t : null;
};

/** Natural order for keys that end in a number ("s2" before "s10"). */
const byNumber = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** Section labels stay in English in every locale: the model reads them, people never do. */
const l = {
  steps: "How to",
  q: "Q",
  a: "A",
  fields: "Form fields",
  article: "Help Centre article",
} as const;

/**
 * One catalog's help text as plain-text sections (one per help page, then the form fields).
 * `exclude` drops any text holding special-category words (checks.ts `specialTerms`): a page
 * whose title holds one is left out whole, any other line on its own — so the help never brings
 * health or safeguarding vocabulary into a turn the output checks would then hold.
 */
export function buildHelpCorpus(
  catalog: Record<string, unknown>,
  exclude: (text: string) => boolean = () => false,
  articles: readonly HelpArticle[] = [],
): string {
  const ok = (t: string | undefined): t is string => !!t && !exclude(t);
  const pages = new Map<string, Map<string, string>>();
  const fields: [string, string][] = [];
  for (const [key, value] of Object.entries(catalog)) {
    const text = clean(value);
    if (!text) continue;
    if (key.startsWith("help.page.")) {
      const [id, ...rest] = key.slice("help.page.".length).split(".");
      if (!id || !rest.length) continue;
      const page = pages.get(id) ?? new Map<string, string>();
      page.set(rest.join("."), text);
      pages.set(id, page);
    } else if (key.startsWith("help.field.")) {
      const parts = key.slice("help.field.".length).split(".");
      if (parts.length === 2 && ok(text)) fields.push([parts.join(" · "), text]);
    }
  }
  const out: string[] = [];
  for (const id of [...pages.keys()].sort(byNumber)) {
    const p = pages.get(id)!;
    const title = p.get("title");
    if (!ok(title)) continue; // UI strings (tab names, buttons), or a special-category page
    const keys = [...p.keys()].sort(byNumber);
    const lines = [`## ${title}`];
    for (const k of keys.filter((name) => name.startsWith("overview."))) {
      const t = p.get(k);
      if (ok(t)) lines.push(t);
    }
    const steps = keys.filter((k) => k.startsWith("howTo.")).map((k) => p.get(k));
    const shown = steps.filter(ok);
    if (shown.length) lines.push(`${l.steps}: ${shown.join(" / ")}`);
    for (const k of keys.filter((name) => name.startsWith("faq.") && name.endsWith(".q"))) {
      const q = p.get(k);
      const a = p.get(`${k.slice(0, -2)}.a`);
      if (ok(q) && ok(a)) lines.push(`${l.q}: ${q} ${l.a}: ${a}`);
    }
    if (lines.length > 1) out.push(lines.join("\n"));
  }
  if (fields.length)
    out.push(
      [
        `## ${l.fields}`,
        ...fields.sort((a, b) => byNumber(a[0], b[0])).map(([k, t]) => `${k}: ${t}`),
      ].join("\n"),
    );
  for (const a of articles) {
    const section = helpArticleSection(a, exclude);
    if (section) out.push(section);
  }
  return out.join("\n\n").slice(0, HELP_CORPUS_MAX);
}

// --- Help Centre articles (apps/academorix/help, MDX) ---------------------------------------------------------

/** One Help Centre article as read from apps/academorix/help/src/content/docs (frontmatter + MDX body). */
export interface HelpArticle {
  title: string;
  description?: string;
  /** The MDX body, without its frontmatter. */
  body: string;
  /** The article's public address, e.g. https://help.academorix.com/en/getting-started/owners. */
  url: string;
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;

/**
 * An MDX article body as plain lines: headings, paragraphs, list items and table rows keep their
 * text; imports, JSX tags (their text children stay), link targets, emphasis and code marks go.
 */
export function mdxToHelpLines(mdx: string): string[] {
  const lines: string[] = [];
  let paragraph: string[] = [];
  let inFence = false;
  const flush = () => {
    const t = paragraph.join(" ").replace(/\s+/g, " ").trim();
    if (t) lines.push(t);
    paragraph = [];
  };
  const inline = (t: string) =>
    t
      .replace(/<[^>]*>/g, " ") // JSX / HTML tags, keeping the text between them
      .replace(/\{[^}]*\}/g, " ") // JSX expressions
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links: their text
      .replace(/(\*\*|__|\*|_)(\S(?:.*?\S)?)\1/g, "$2") // emphasis
      .replace(/`([^`]*)`/g, "$1") // inline code
      .replace(/\s+/g, " ")
      .trim();
  for (const raw of mdx.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      flush();
      continue;
    }
    if (inFence) continue;
    if (!line || /^(import|export)\s/.test(line)) {
      flush();
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const t = inline(heading[1]!);
      if (t) lines.push(/[.?!:]$/.test(t) ? t : `${t}:`);
    } else if (line.startsWith("|")) {
      flush();
      if (/^\|[\s|:-]+\|$/.test(line)) continue; // the header separator row
      const cells = line
        .split("|")
        .map((c) => inline(c))
        .filter(Boolean);
      if (cells.length) lines.push(cells.join(" · "));
    } else if (item) {
      flush();
      paragraph = [`- ${item[1]}`];
    } else if (/^<\/?[A-Za-z][^>]*>$/.test(line)) {
      flush(); // a component tag on its own line (<Callout title="…">, <Card … />): its title only
      const title = /\stitle="([^"]+)"/.exec(line)?.[1];
      if (title) lines.push(title);
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return lines
    .map((t) => (t.startsWith("- ") ? `- ${inline(t.slice(2))}` : inline(t)))
    .filter((t) => t && t !== "-" && t !== ":");
}

/**
 * An article as one corpus section: `## title`, the description, the body lines, then where to
 * read it. Like a help page, an article whose title holds special-category words is left out
 * whole and any other line on its own; lines with an email address or a {placeholder} too.
 */
export function helpArticleSection(
  article: HelpArticle,
  exclude: (text: string) => boolean = () => false,
): string | null {
  const title = clean(article.title);
  if (!title || exclude(title)) return null;
  const keep = (t: string | null | undefined): t is string =>
    !!t && !exclude(t) && !EMAIL.test(t) && !PLACEHOLDER.test(t);
  const description = clean(article.description);
  const kept = mdxToHelpLines(article.body).filter(keep);
  // A heading whose every line was left out goes too (the next line is a heading, or none).
  const heading = (t: string | undefined) => t === undefined || /[:?]$/.test(t);
  const body = kept.filter((t, i) => !(/[:?]$/.test(t) && heading(kept[i + 1])));
  if (!body.length) return null;
  return [
    `## ${title}`,
    ...(keep(description) ? [description] : []),
    ...body,
    ...(keep(article.url) ? [`${l.article}: ${article.url}`] : []),
  ].join("\n");
}

// --- when the help goes with a question ------------------------------------------------------------

/**
 * Whether a question asks how to use the app (EN / AR / RU), so the help block is worth sending.
 * A cheap, local guess: no model call; a miss only means the answer comes without the help text.
 */
export function looksLikeHowTo(question: string): boolean {
  const q = question.toLowerCase();
  return [
    /\bhow (do|can|should|to)\b/,
    /\bwhere (do|can|is|are|does)\b/,
    /\bwhat does .+ (mean|do)\b/,
    /\b(can i|is it possible to|steps? to|help me (set up|create|add|find))\b/,
    /\b(set up|setup|turn on|turn off|enable|disable|invite)\b/,
    /(كيف|أين|اين|ما معنى|هل يمكنني|خطوات|إعداد|تفعيل|إيقاف|دعوة)/,
    /(как |где |что означает|можно ли|шаги|настро|включить|отключить|пригласить)/,
  ].some((r) => r.test(q));
}
