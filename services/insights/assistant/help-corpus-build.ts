/*
 * The help corpus (docs/plans/ai-assistant-phases-2026-11-11.md item 7, C9), the pure part: one
 * plain-text reference per language that the engine sends as a cached system block for how-to
 * questions, built from two public sources:
 *
 *   1. the in-product help text of one i18n catalog (`help.page.<id>.*`: title, overview, how-to
 *      steps, FAQ; and `help.field.<form>.<field>`), which the console's Help panel renders;
 *   2. the Help Centre articles (apps/docs/content/docs/**.mdx, help.academorix.com): the MDX there
 *      is the single source of both the public site and these answers. An Arabic or Russian
 *      article joins its language's corpus only once it has its own `.ar.mdx` / `.ru.mdx` file.
 *
 * Public product help only: no academy records, no tenant data, no strings with an unfilled
 * {placeholder}, no email addresses. The marketing site's pages are page-builder documents
 * computed in TypeScript and are not part of it (yet).
 *
 * The engine takes at most HELP_CORPUS_MAX characters, and the whole corpus no longer fits, so
 * the cut is deliberate (`planHelpCorpus`): the in-product help goes first, then the articles in
 * HELP_ARTICLE_PRIORITY order, each one whole; at the first article that would cross the limit,
 * it and every article after it are left out. Nothing is ever sliced mid-text. The left-out
 * articles are named in HELP_CORPUS_LEFT_OUT, and the generator and the test fail when the cut
 * moves, so a person decides where it falls.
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
 * The Help Centre articles in priority order, most important first, by path without the language
 * (`/` is the Help Centre home). When the corpus is over the limit, the articles at the end of this
 * order are the ones left out.
 *
 * The Help Centre keeps no analytics, so there is no count of reading to sort by. The only
 * priority signal in the repository is the editor's Popular list (apps/docs/lib/guides.ts
 * `POPULAR`), which comes first in its own order. The rest is a hand order:
 *   1. day-to-day work: people, sessions and registers, payments;
 *   2. the app for each role, then roles and signing in;
 *   3. setup done once (structure, seasons, settings, sports, staff records);
 *   4. safety, your data and the AI page (the CTO's rulings, 30 Nov: /privacy-and-data/your-data
 *      and /privacy-and-data/ai are always in the English corpus), then troubleshooting;
 *   5. reference pages last: support access, where data is stored, cookies and analytics, and the
 *      Help Centre home (section cards only, whose words every section page repeats).
 * Every English article the filters keep has exactly one place here (help-corpus.test.ts checks
 * it), so a new article gets a deliberate place, never the bottom by default.
 */
export const HELP_ARTICLE_PRIORITY: readonly string[] = [
  // The editor's Popular list (apps/docs/lib/guides.ts), in its order.
  "/getting-started/owners",
  "/getting-started/staff",
  "/schedule-and-attendance/registers",
  "/payments-and-invoices/invoices",
  "/mobile-app/getting-the-app",
  "/troubleshooting/signing-in",
  // 1. Day-to-day work.
  "/people-and-families/athletes",
  "/people-and-families/families",
  "/people-and-families/registrations",
  "/schedule-and-attendance/sessions",
  "/schedule-and-attendance/check-in-and-pickup",
  "/schedule-and-attendance/bookings-and-credits",
  "/payments-and-invoices/taking-payments",
  "/payments-and-invoices/memberships-and-pricing",
  "/payments-and-invoices/refunds",
  // 2. The app for each role, then roles and signing in.
  "/mobile-app/families",
  "/mobile-app/coaches",
  "/mobile-app/athletes",
  "/mobile-app/notifications",
  "/getting-started/roles",
  "/getting-started/sign-in-and-security",
  // 3. Setup, done once.
  "/academy-setup/structure",
  "/academy-setup/seasons-and-teams",
  "/academy-setup/settings",
  "/academy-setup/sports-and-terminology",
  "/people-and-families/staff-and-credentials",
  // 4. Safety, your data and the AI, then troubleshooting.
  "/safety/incidents-and-emergencies",
  "/safety/consents-and-access-log",
  // The CTO's rulings (30 Nov, ACA-2736): your data and the AI page are always in the English
  // corpus, so both sit above troubleshooting and lower articles are the ones cut (contact
  // support among them: the app links to support anyway).
  "/privacy-and-data/your-data",
  "/privacy-and-data/ai",
  "/troubleshooting/messages-not-arriving",
  "/troubleshooting/missing-pages-or-data",
  "/troubleshooting/app-problems",
  "/troubleshooting/contact-support",
  // 5. Reference pages, the first to go.
  "/troubleshooting/support-access",
  "/privacy-and-data/where-data-is-stored",
  "/privacy-and-data/cookies-and-analytics",
  "/",
];

/**
 * The articles each language's corpus leaves out to stay within HELP_CORPUS_MAX: always the tail
 * of HELP_ARTICLE_PRIORITY (`planHelpCorpus` computes it, this list confirms it). When an article
 * grows or a new one arrives and the cut moves, help-corpus-gen.ts and help-corpus.test.ts fail
 * until this list is updated on purpose. Each article stays on help.academorix.com either way.
 */
export const HELP_CORPUS_LEFT_OUT: Readonly<Record<HelpLocale, readonly string[]>> = {
  en: [
    "/troubleshooting/missing-pages-or-data",
    "/troubleshooting/app-problems",
    "/troubleshooting/contact-support",
    "/troubleshooting/support-access",
    "/privacy-and-data/where-data-is-stored",
    "/privacy-and-data/cookies-and-analytics",
    "/",
  ],
  ar: [],
  ru: [],
};

const LOCALE_PREFIX = new RegExp(`^/(${HELP_LOCALES.join("|")})(?=/|$)`);

/**
 * An article's path without host or language, as HELP_ARTICLE_PRIORITY names it:
 * `https://help.academorix.com/en/getting-started/owners` gives `/getting-started/owners`, and
 * the Help Centre home (`…/en`) gives `/`.
 */
export function helpArticlePath(url: string): string {
  const path = url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "").split(/[?#]/)[0] ?? "";
  return path.replace(LOCALE_PREFIX, "") || "/";
}

/** A corpus and where its cut fell (`planHelpCorpus`). */
export interface HelpCorpusPlan {
  /** The corpus: the in-product help, then every included article whole. */
  text: string;
  /** The included articles' paths, in priority order. */
  included: string[];
  /** The articles left out to fit the limit, in priority order: always the order's tail. */
  leftOut: string[];
}

/**
 * The articles in priority order: the ones `priority` names by their place there, any other after
 * them in the order given (the Help Centre's reading order). Stable.
 */
function byPriority(articles: readonly HelpArticle[], priority: readonly string[]): HelpArticle[] {
  const rank = new Map(priority.map((path, i) => [path, i]));
  return articles
    .map((article, i) => ({
      article,
      i,
      r: rank.get(helpArticlePath(article.url)) ?? priority.length,
    }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ article }) => article);
}

/**
 * One language's corpus with a deliberate cut. The in-product help (`buildHelpCorpus`'s pages and
 * form fields) always goes in whole; it alone over `max` throws rather than being cut. Then the
 * articles, in `priority` order, each whole: at the first one that would take the corpus over
 * `max`, it and every article after it are left out, even a shorter one that would still fit, so
 * a less important article never takes the place of a more important one. An article the
 * special-category filter empties is neither included nor left out (as before). Never slices.
 */
export function planHelpCorpus(
  catalog: Record<string, unknown>,
  exclude: (text: string) => boolean = () => false,
  articles: readonly HelpArticle[] = [],
  max: number = HELP_CORPUS_MAX,
  priority: readonly string[] = HELP_ARTICLE_PRIORITY,
): HelpCorpusPlan {
  let text = inProductSections(catalog, exclude).join("\n\n");
  if (text.length > max)
    throw new RangeError(
      `the in-product help alone is ${text.length} characters, over the ${max} limit: shorten the help.page.* text`,
    );
  const included: string[] = [];
  const leftOut: string[] = [];
  for (const article of byPriority(articles, priority)) {
    const section = helpArticleSection(article, exclude);
    if (!section) continue;
    const path = helpArticlePath(article.url);
    const next = text ? `${text}\n\n${section}` : section;
    if (leftOut.length > 0 || next.length > max) {
      leftOut.push(path);
      continue;
    }
    text = next;
    included.push(path);
  }
  return { text, included, leftOut };
}

/**
 * One catalog's help text as plain-text sections (one per help page, then the form fields), then
 * the Help Centre articles in priority order up to the deliberate cut (`planHelpCorpus`).
 * `exclude` drops any text holding special-category words (checks.ts `specialTerms`): a page
 * whose title holds one is left out whole, any other line on its own — so the help never brings
 * health or safeguarding vocabulary into a turn the output checks would then hold.
 */
export function buildHelpCorpus(
  catalog: Record<string, unknown>,
  exclude: (text: string) => boolean = () => false,
  articles: readonly HelpArticle[] = [],
): string {
  return planHelpCorpus(catalog, exclude, articles).text;
}

/** The in-product help (`help.page.*` pages, then `help.field.*`) as corpus sections. */
function inProductSections(
  catalog: Record<string, unknown>,
  exclude: (text: string) => boolean,
): string[] {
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
  for (const [, p] of [...pages].sort(([a], [b]) => byNumber(a, b))) {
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
  return out;
}

// --- Help Centre articles (apps/docs, MDX) ---------------------------------------------------------

/** One Help Centre article as read from apps/docs/content/docs (frontmatter + MDX body). */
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

/** Whether a line may go into a corpus: not left out, no email address, no {placeholder}. */
const keepLine =
  (exclude: (text: string) => boolean) =>
  (t: string | null | undefined): t is string =>
    !!t && !exclude(t) && !EMAIL.test(t) && !PLACEHOLDER.test(t);

/**
 * An article's title and its kept lines (the description, then the body). Like a help page, an
 * article whose title holds special-category words is left out whole and any other line on its
 * own; lines with an email address or a {placeholder} too. A heading whose every line was left out
 * goes with them. Null when nothing is left. Shared by the help corpus (`helpArticleSection`) and
 * the Help Centre Assistant's per-article corpus (docs-help-build.ts).
 */
export function helpArticleLines(
  article: HelpArticle,
  exclude: (text: string) => boolean = () => false,
): { title: string; lines: string[] } | null {
  const title = clean(article.title);
  if (!title || exclude(title)) return null;
  const keep = keepLine(exclude);
  const description = clean(article.description);
  const kept = mdxToHelpLines(article.body).filter(keep);
  // A heading whose every line was left out goes too (the next line is a heading, or none).
  const heading = (t: string | undefined) => t === undefined || /[:?]$/.test(t);
  const body = kept.filter((t, i) => !(/[:?]$/.test(t) && heading(kept[i + 1])));
  if (!body.length) return null;
  return { title, lines: [...(keep(description) ? [description] : []), ...body] };
}

/**
 * An article as one corpus section: `## title`, the description, the body lines (as
 * `helpArticleLines` keeps them), then where to read it.
 */
export function helpArticleSection(
  article: HelpArticle,
  exclude: (text: string) => boolean = () => false,
): string | null {
  const kept = helpArticleLines(article, exclude);
  if (!kept) return null;
  return [
    `## ${kept.title}`,
    ...kept.lines,
    ...(keepLine(exclude)(article.url) ? [`${l.article}: ${article.url}`] : []),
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
