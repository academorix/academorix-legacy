import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { agentInstructions } from "./agent/instructions";
import { specialTerms } from "./checks";
import { helpCorpus, wantsHelp } from "./help";
import { HELP_CORPUS } from "./generated/help-corpus";
import { readHelpArticles, splitFrontmatter } from "../../scripts/help-articles";
import {
  buildHelpCorpus,
  HELP_ARTICLE_PRIORITY,
  helpArticlePath,
  helpArticleSection,
  HELP_CORPUS_LEFT_OUT,
  HELP_CORPUS_MAX,
  HELP_LOCALES,
  looksLikeHowTo,
  mdxToHelpLines,
  planHelpCorpus,
  type HelpArticle,
} from "./help-corpus-build";
import { NO_PROFILE } from "./agent/profile";

/*
 * The help corpus (docs/plans/ai-assistant-phases-2026-11-11.md item 7): public help only (the
 * catalogs' in-product help and the Help Centre articles in apps/docs/content/docs), current with
 * both (run `pnpm --filter @academorix/backend help-corpus:gen` when this fails), within the
 * engine's 120 000-character limit, with no special-category words. The limit is kept: the cut
 * is deliberate (articles in HELP_ARTICLE_PRIORITY order, each whole, the ones left out named in
 * HELP_CORPUS_LEFT_OUT), never an accident of slicing.
 */

const here = dirname(fileURLToPath(import.meta.url));
const catalog = (l: string) =>
  JSON.parse(
    readFileSync(resolve(here, `../../../packages/figentra/i18n/locales/${l}.json`), "utf8"),
  ) as Record<string, unknown>;
const exclude = (t: string) => specialTerms(t).length > 0;
const root = resolve(here, "../../..");

describe("generated help corpus", () => {
  it.each(HELP_LOCALES)("%s is current with the catalog and the Help Centre articles", (l) => {
    expect(HELP_CORPUS[l]).toBe(buildHelpCorpus(catalog(l), exclude, readHelpArticles(root, l)));
  });

  it.each(HELP_LOCALES)(
    "%s: the cut is deliberate: priority order, whole articles, the explicit left-out list",
    (l) => {
      const articles = readHelpArticles(root, l);
      // Russian has no translated article yet; English and Arabic have most of them.
      expect(articles.length).toBeGreaterThanOrEqual({ en: 20, ar: 20, ru: 0 }[l]);
      const plan = planHelpCorpus(catalog(l), exclude, articles);
      const byPath = new Map(articles.map((a) => [helpArticlePath(a.url), a]));
      const text = (path: string) => {
        const a = byPath.get(path);
        return a ? helpArticleSection(a, exclude) : null;
      };
      const kept = articles.filter((a) => helpArticleSection(a, exclude) !== null);
      // Exactly the explicit list is left out, and that list is the tail of the priority order.
      expect(plan.leftOut).toEqual(HELP_CORPUS_LEFT_OUT[l]);
      const order = [...plan.included, ...plan.leftOut];
      expect([...order].sort()).toEqual(kept.map((a) => helpArticlePath(a.url)).sort());
      const ranks = order.map((path) => HELP_ARTICLE_PRIORITY.indexOf(path));
      expect(ranks.every((r) => r >= 0)).toBe(true);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      // Every included article is there whole, and the last one ends the corpus: nothing sliced.
      for (const path of plan.included) expect(HELP_CORPUS[l]).toContain(text(path));
      const last = plan.included.at(-1);
      const tail = last === undefined ? "" : `\n\n${text(last)}`;
      expect(HELP_CORPUS[l].endsWith(tail)).toBe(true);
      // No left-out article is there, not even its title or its address.
      const lines = new Set(HELP_CORPUS[l].split("\n"));
      for (const path of plan.leftOut) {
        const a = byPath.get(path);
        expect(a).toBeDefined();
        if (!a) continue;
        expect(lines.has(`Help Centre article: ${a.url}`)).toBe(false);
        expect(lines.has(`## ${a.title}`)).toBe(false);
      }
      // Adding the first left-out article back would cross the limit: the cut is not premature.
      const first = plan.leftOut[0];
      const room = first === undefined ? 0 : `\n\n${text(first)}`.length;
      expect(first === undefined || HELP_CORPUS[l].length + room > HELP_CORPUS_MAX).toBe(true);
    },
  );

  it("every English article the filters keep has one place in the priority order", () => {
    const kept = readHelpArticles(root, "en")
      .filter((a) => helpArticleSection(a, exclude) !== null)
      .map((a) => helpArticlePath(a.url));
    expect(new Set(HELP_ARTICLE_PRIORITY).size).toBe(HELP_ARTICLE_PRIORITY.length);
    expect([...HELP_ARTICLE_PRIORITY].sort()).toEqual([...kept].sort());
  });

  it("the priority order starts with the Help Centre editor's Popular list, in its order", () => {
    // apps/docs/lib/guides.ts POPULAR: the only priority signal in the repository (no analytics).
    const guides = readFileSync(resolve(root, "apps/docs/lib/guides.ts"), "utf8");
    const block = /export const POPULAR[^=]*=\s*\[([^\]]*)\]/.exec(guides)?.[1] ?? "";
    const popular = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(popular.length).toBeGreaterThan(0);
    expect(HELP_ARTICLE_PRIORITY.slice(0, popular.length)).toEqual(popular);
  });

  it.each(HELP_LOCALES)("%s fits the engine's limit and holds only help text", (l) => {
    const c = HELP_CORPUS[l];
    expect(c.length).toBeGreaterThan(10_000);
    expect(c.length).toBeLessThanOrEqual(HELP_CORPUS_MAX);
    expect(c).not.toMatch(/\{[A-Za-z0-9_]+\}/);
    expect(specialTerms(c)).toEqual([]);
    // No record ids or contact details: it is product help, never academy data.
    expect(c).not.toMatch(/\b(usr|ath|per|ten|inv)_[A-Za-z0-9]{6,}/);
    expect(c).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  });
});

describe("buildHelpCorpus", () => {
  const tiny = {
    "help.page.invites.title": "Family invites",
    "help.page.invites.overview.2": "Second paragraph.",
    "help.page.invites.overview.1": "Invite guardians by email.",
    "help.page.invites.howTo.s10": "Last step.",
    "help.page.invites.howTo.s2": "Pick the child.",
    "help.page.invites.faq.f1.q": "Can I resend?",
    "help.page.invites.faq.f1.a": "Yes, from the invite list.",
    "help.page.invites.faq.f2.q": "About injuries?",
    "help.page.invites.faq.f2.a": "Ask the medical team.",
    "help.page.open": "Help: {page}",
    "help.page.tab.overview": "Overview",
    "help.page.medical.title": "Medical cards",
    "help.page.medical.overview.1": "Shown to on-duty coaches.",
    "help.field.guardian.isPrimary": "The main contact.",
    "help.field.open": "Help: {field}",
    "console.other": "Not help",
  };

  it("one section per page in reading order, form fields last, UI strings left out", () => {
    expect(buildHelpCorpus(tiny, exclude)).toBe(
      [
        "## Family invites",
        "Invite guardians by email.",
        "Second paragraph.",
        "How to: Pick the child. / Last step.",
        "Q: Can I resend? A: Yes, from the invite list.",
        "",
        "## Form fields",
        "guardian · isPrimary: The main contact.",
      ].join("\n"),
    );
  });

  it("without the special-category filter every page is kept", () => {
    expect(buildHelpCorpus(tiny)).toContain("## Medical cards");
  });
});

describe("planHelpCorpus (the deliberate cut)", () => {
  const help = { "help.page.a.title": "Page", "help.page.a.overview.1": "In-product help." };
  const base = "## Page\nIn-product help.";
  const art = (path: string, words: number): HelpArticle => ({
    title: `T${path}`,
    body: "word ".repeat(words),
    url: `https://help.academorix.com/en${path}`,
  });
  const size = (a: HelpArticle) => (helpArticleSection(a) ?? "").length + 2;
  const big = art("/big", 40);
  const one = art("/one", 10);
  const small = art("/small", 2);
  const priority = ["/one", "/big", "/small"];

  it("goes in priority order, not reading order", () => {
    const plan = planHelpCorpus(help, undefined, [small, big, one], 10_000, priority);
    expect(plan.included).toEqual(["/one", "/big", "/small"]);
    expect(plan.text.indexOf("T/one")).toBeLessThan(plan.text.indexOf("T/big"));
    expect(plan.text.indexOf("T/big")).toBeLessThan(plan.text.indexOf("T/small"));
    expect(plan.leftOut).toEqual([]);
  });

  it("stops at the first article that does not fit: it and every later one are left out", () => {
    // Room for /one and for /small, but not for /big: /small still goes, as /big came first.
    const max = base.length + size(one) + size(small) + 1;
    expect(base.length + size(one) + size(big)).toBeGreaterThan(max);
    const plan = planHelpCorpus(help, undefined, [one, big, small], max, priority);
    expect(plan.included).toEqual(["/one"]);
    expect(plan.leftOut).toEqual(["/big", "/small"]);
    expect(plan.text).toBe(`${base}\n\n${helpArticleSection(one)}`);
    expect(plan.text.length).toBeLessThanOrEqual(max);
  });

  it("never slices: at exactly the limit the article goes in whole, one character less leaves it out", () => {
    const exact = base.length + size(one);
    expect(planHelpCorpus(help, undefined, [one], exact, priority).included).toEqual(["/one"]);
    const short = planHelpCorpus(help, undefined, [one], exact - 1, priority);
    expect(short.included).toEqual([]);
    expect(short.leftOut).toEqual(["/one"]);
    expect(short.text).toBe(base);
  });

  it("an article the order does not name goes after the named ones, in reading order", () => {
    const extra = art("/extra", 1);
    const later = art("/later", 1);
    const plan = planHelpCorpus(help, undefined, [extra, small, later, one], 10_000, priority);
    expect(plan.included).toEqual(["/one", "/small", "/extra", "/later"]);
  });

  it("an article the special-category filter empties is neither included nor left out", () => {
    const hidden = { ...art("/one", 3), title: "Medical records" };
    const plan = planHelpCorpus(help, exclude, [hidden, small], 10_000, priority);
    expect(plan.included).toEqual(["/small"]);
    expect(plan.leftOut).toEqual([]);
  });

  it("refuses, rather than cuts, when the in-product help alone is over the limit", () => {
    expect(() => planHelpCorpus(help, undefined, [], base.length - 1, priority)).toThrow(
      RangeError,
    );
    expect(planHelpCorpus(help, undefined, [], base.length, priority).text).toBe(base);
  });

  it("buildHelpCorpus is the plan's text", () => {
    const articles = readHelpArticles(root, "en");
    expect(buildHelpCorpus(catalog("en"), exclude, articles)).toBe(
      planHelpCorpus(catalog("en"), exclude, articles).text,
    );
  });

  it("names an article by its path without host or language", () => {
    expect(helpArticlePath("https://help.academorix.com/en/getting-started/owners")).toBe(
      "/getting-started/owners",
    );
    expect(helpArticlePath("https://help.academorix.com/ar/safety/incidents?x=1#y")).toBe(
      "/safety/incidents",
    );
    expect(helpArticlePath("https://help.academorix.com/ru")).toBe("/");
    expect(helpArticlePath("https://help.academorix.com/english/x")).toBe("/english/x");
  });
});

describe("Help Centre articles (MDX)", () => {
  const mdx = [
    'import { X } from "y";',
    "",
    "## Invite a family",
    "",
    "Open **Families** and press [Invite](/people-and-families/families).",
    "It works for `7 days`.",
    "",
    '<Callout title="Held until you go live">',
    "  Invitations wait until then.",
    "</Callout>",
    "",
    "1. Pick the child.",
    "2. Send it.",
    "",
    "| Role | Use |",
    "| --- | --- |",
    "| Owner | Everything |",
    "",
    "## Medical cards",
    "",
    "Shown to on-duty coaches.",
    "",
    "Write to hello@academorix.com.",
  ].join("\n");

  it("turns MDX into plain lines: headings, paragraphs, list items, table rows", () => {
    expect(mdxToHelpLines(mdx)).toEqual([
      "Invite a family:",
      "Open Families and press Invite. It works for 7 days.",
      "Held until you go live",
      "Invitations wait until then.",
      "- Pick the child.",
      "- Send it.",
      "Role · Use",
      "Owner · Everything",
      "Medical cards:",
      "Shown to on-duty coaches.",
      "Write to hello@academorix.com.",
    ]);
  });

  it("one section per article; special-category, email and emptied headings left out", () => {
    const article = {
      title: "Family invites",
      description: "Invite guardians.",
      body: mdx,
      url: "https://help.academorix.com/x",
    };
    expect(helpArticleSection(article, exclude)).toBe(
      [
        "## Family invites",
        "Invite guardians.",
        "Invite a family:",
        "Open Families and press Invite. It works for 7 days.",
        "Held until you go live",
        "Invitations wait until then.",
        "- Pick the child.",
        "- Send it.",
        "Role · Use",
        "Owner · Everything",
        "Shown to on-duty coaches.",
        "Help Centre article: https://help.academorix.com/x",
      ].join("\n"),
    );
    expect(helpArticleSection({ ...article, title: "Medical records" }, exclude)).toBeNull();
  });

  it("reads frontmatter, and only translated files for Arabic and Russian", () => {
    expect(splitFrontmatter('---\ntitle: "A: b"\ndescription: C\n---\nBody').data).toEqual({
      title: "A: b",
      description: "C",
    });
    for (const l of ["ar", "ru"] as const)
      for (const a of readHelpArticles(root, l)) expect(a.url).toContain(`/${l}`);
  });
});

describe("looksLikeHowTo", () => {
  it.each([
    "How do I invite a family?",
    "where can I change the academy logo",
    "What does 'carry over' mean?",
    "Can I export the register?",
    "كيف أدعو عائلة؟",
    "أين أجد الفواتير",
    "Как пригласить семью?",
    "Где посмотреть счета?",
  ])("a how-to: %s", (q) => expect(looksLikeHowTo(q)).toBe(true));

  it.each([
    "Who is missing on Tuesday?",
    "Summarise my week",
    "Book my child into the next session",
    "ما هي حصص هذا الأسبوع",
    "Кто пропустил тренировку?",
  ])("about records, not the app: %s", (q) => expect(looksLikeHowTo(q)).toBe(false));
});

describe("help answers in the chat agent (ai.helpDocs)", () => {
  it("flag off: never, whatever the question", () => {
    expect(wantsHelp(false, "How do I invite a family?")).toBe(false);
    expect(wantsHelp(false, "Who is missing?")).toBe(false);
  });

  it("flag on: only for a how-to question", () => {
    expect(wantsHelp(true, "How do I invite a family?")).toBe(true);
    expect(wantsHelp(true, "Who is missing?")).toBe(false);
  });

  it("serves the person's language, English for any other", () => {
    expect(helpCorpus("ar")).toBe(HELP_CORPUS.ar);
    expect(helpCorpus("xx")).toBe(HELP_CORPUS.en);
  });

  it("the instructions change only when the help goes with the question", () => {
    const profile = { ...NO_PROFILE, staff: true };
    const base = agentInstructions({ locale: "en", profile, writes: false });
    expect(agentInstructions({ locale: "en", profile, writes: false, help: false })).toBe(base);
    expect(agentInstructions({ locale: "en", profile, writes: false, help: true })).toContain(
      "reference help text",
    );
    expect(base).not.toContain("reference help text");
  });
});
