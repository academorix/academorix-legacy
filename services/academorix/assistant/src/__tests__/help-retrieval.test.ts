import { describe, expect, it } from "vitest";

import { HELP_CORPUS } from "../modules/assistant/generated/help-corpus";
import { helpContext, helpIndex } from "../modules/help/functions/help.function";
import {
  HELP_ARTICLE_PRIORITY,
  HELP_CORPUS_MAX,
  HELP_SECTION_SEPARATOR,
} from "../modules/help/functions/help-corpus-build.function";
import {
  buildHelpIndex,
  estimateTokens,
  HELP_MAX_SECTIONS,
  HELP_TOKEN_BUDGET,
  helpTerms,
  retrieveHelp,
  scoreHelpSections,
  splitHelpCorpus,
} from "../modules/ai_consent/functions/help-retrieval";

/*
 * Help retrieval (ACA-2879): a how-to question gets the help sections relevant to it, each whole,
 * within a token budget, never the whole corpus. Pure: the synthetic corpus pins the ranking and
 * budget rules; the real corpus shows the articles the old 120 000-character cut left out (the tail
 * of HELP_ARTICLE_PRIORITY) are found when they are the answer.
 */

const section = (title: string, ...lines: string[]) => [`## ${title}`, ...lines].join("\n");
const article = (title: string, path: string, ...lines: string[]) =>
  section(title, ...lines, `Help Centre article: https://help.academorix.com/en${path}`);

const SECTIONS = [
  section(
    "Family invites",
    "Invite guardians by email from the family page.",
    "How to: Open Families / Press Invite",
  ),
  section("Form fields", "guardian · isPrimary: The main contact."),
  article(
    "Invoices",
    "/payments-and-invoices/invoices",
    "Send an invoice to a family.",
    "Invoices are paid online.",
  ),
  article(
    "Refunds",
    "/payments-and-invoices/refunds",
    "Refund a payment from the invoice.",
    "A refund goes back to the card.",
  ),
  article(
    "Cookies and analytics choices",
    "/privacy-and-data/cookies-and-analytics",
    "Turn analytics cookies off in your browser settings.",
  ),
];
const corpus = SECTIONS.join(HELP_SECTION_SEPARATOR);
const index = buildHelpIndex(splitHelpCorpus(corpus));
/** The Help Centre article a retrieval's text names, best first. */
const articlePaths = (text: string | null) =>
  [
    ...(text ?? "").matchAll(
      /^Help Centre article: https:\/\/help\.academorix\.com\/[a-z]{2}(\/\S*)$/gm,
    ),
  ].map((m) => m[1]);

describe("splitHelpCorpus", () => {
  it("gives back the corpus's sections, whole, in order", () => {
    expect(splitHelpCorpus(corpus)).toEqual(SECTIONS);
    expect(splitHelpCorpus("")).toEqual([]);
  });

  it.each(["en", "ar", "ru"] as const)("%s: the real corpus splits and joins back exactly", (l) => {
    const sections = splitHelpCorpus(HELP_CORPUS[l]);
    expect(sections.join(HELP_SECTION_SEPARATOR)).toBe(HELP_CORPUS[l]);
    expect(sections.every((s) => s.startsWith("## "))).toBe(true);
  });
});

describe("helpTerms (EN / AR / RU)", () => {
  it("folds case and English endings, and drops stop words", () => {
    expect(helpTerms("How do I invite Families?")).toEqual(["invit", "family"]);
    expect(helpTerms("inviting invited invites")).toEqual(["invit", "invit", "invit"]);
    expect(helpTerms("the invoices")).toEqual(["invoic"]);
    expect(helpTerms("how do I do it?")).toEqual([]);
  });

  it("folds Arabic marks, letter forms and the article", () => {
    expect(helpTerms("الفاتورة")).toEqual(helpTerms("فاتوره"));
    expect(helpTerms("تُخزَّن")).toEqual(helpTerms("تخزن"));
    expect(helpTerms("إعداد")).toEqual(helpTerms("اعداد"));
    expect(helpTerms("كيف أدعو عائلة؟")).toEqual(["ادعو", "عائل"]);
  });

  it("folds Russian endings and ё", () => {
    expect(helpTerms("семью")).toEqual(helpTerms("семьи"));
    expect(helpTerms("счета")).toEqual(helpTerms("счёт"));
    expect(helpTerms("Как пригласить семью?")).toEqual(["приглас", "семь"]);
  });
});

describe("estimateTokens", () => {
  it("counts about four Latin characters or two Arabic / Cyrillic ones a token, rounding up", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    expect(estimateTokens("كيف")).toBe(2);
    expect(estimateTokens("семья")).toBe(3);
  });
});

describe("retrieveHelp (ranking)", () => {
  it("ranks the section about the question first; a title match outweighs a body match", () => {
    const r = retrieveHelp(index, "How do I refund an invoice?");
    expect(r.fallback).toBe(false);
    // "Refunds" names it in the title; "Invoices" holds "invoice" in its title, "refund" nowhere.
    expect(r.titles[0]).toBe("Refunds");
    expect(r.titles).toContain("Invoices");
    expect(r.titles).not.toContain("Cookies and analytics choices");
  });

  it("finds an article at the tail of the priority order when it is the answer", () => {
    const r = retrieveHelp(index, "How do I turn off analytics cookies?");
    expect(r.titles).toEqual(["Cookies and analytics choices"]);
  });

  it("scores 0 for a section sharing no word, and is deterministic", () => {
    const scores = scoreHelpSections(index, "cookies");
    expect(scores.filter((s) => s > 0)).toHaveLength(1);
    expect(retrieveHelp(index, "invoice refund")).toEqual(retrieveHelp(index, "invoice refund"));
  });

  it("sends each chosen section whole, best first, separated like the corpus", () => {
    const r = retrieveHelp(index, "How do I refund an invoice?");
    const parts = splitHelpCorpus(r.text ?? "");
    expect(parts.map((p) => p.split("\n")[0])).toEqual(r.titles.map((t) => `## ${t}`));
    for (const p of parts) expect(SECTIONS).toContain(p);
    expect(r.tokens).toBe(parts.reduce((n, p) => n + estimateTokens(p), 0));
  });
});

describe("retrieveHelp (budget)", () => {
  const long = (title: string, refunds: number, words: number) =>
    section(title, `${"refund ".repeat(refunds)}${"word ".repeat(words)}`);

  it("stays within the token budget, skipping a section that does not fit for a smaller one", () => {
    const big = long("Refund big", 200, 400);
    const small = long("Refund small", 1, 10);
    const top = section("Refund rules", "The refund rules.");
    const others = ["Sessions", "Teams", "Seasons", "Venues", "Badges", "Kits"].map((t) =>
      section(t, `About ${t.toLowerCase()}.`),
    );
    const i = buildHelpIndex([top, big, small, ...others]);
    // The big one ranks above the small one: it is skipped for its size, not its score.
    const [topScore = 0, bigScore = 0, smallScore = 0] = scoreHelpSections(i, "refund rules");
    expect(topScore).toBeGreaterThan(bigScore);
    expect(bigScore).toBeGreaterThan(smallScore);
    const budget = estimateTokens(top) + estimateTokens(small) + 5;
    const r = retrieveHelp(i, "refund rules", { budget });
    expect(r.titles).toEqual(["Refund rules", "Refund small"]);
    expect(r.tokens).toBeLessThanOrEqual(budget);
  });

  it("the best section always goes whole, even alone over the budget: nothing is dropped for size", () => {
    const huge = section("Refunds", `refund ${"word ".repeat(20_000)}`);
    const other = section("Invoices", "Send an invoice.");
    const r = retrieveHelp(buildHelpIndex([other, huge]), "refund");
    expect(r.titles).toEqual(["Refunds"]);
    expect(r.text).toBe(huge);
    expect(r.tokens).toBeGreaterThan(HELP_TOKEN_BUDGET);
  });

  it("never sends a section over the engine's limit", () => {
    const over = section("Refunds", `refund ${"x".repeat(HELP_CORPUS_MAX)}`);
    const ok = section("Refund rules", "refund");
    const r = retrieveHelp(buildHelpIndex([over, ok]), "refund");
    expect(r.titles).toEqual(["Refund rules"]);
  });

  it("sends at most HELP_MAX_SECTIONS sections", () => {
    const many = Array.from({ length: HELP_MAX_SECTIONS + 4 }, (_, n) =>
      section(`Refund ${n}`, "refund"),
    );
    expect(retrieveHelp(buildHelpIndex(many), "refund").titles).toHaveLength(HELP_MAX_SECTIONS);
  });

  it("a question matching nothing gets the articles in corpus (priority) order, then the rest", () => {
    const r = retrieveHelp(index, "how do I do it?");
    expect(r.fallback).toBe(true);
    expect(r.titles).toEqual([
      "Invoices",
      "Refunds",
      "Cookies and analytics choices",
      "Family invites",
      "Form fields",
    ]);
    expect(retrieveHelp(buildHelpIndex([]), "anything")).toEqual({
      text: null,
      titles: [],
      tokens: 0,
      fallback: true,
    });
  });
});

describe("the real help corpus", () => {
  /** The articles the old whole-corpus load left out (the tail of the priority order). */
  const OLD_LEFT_OUT = [
    "/troubleshooting/support-access",
    "/privacy-and-data/where-data-is-stored",
    "/privacy-and-data/cookies-and-analytics",
  ];

  it("the articles the old cut left out are the tail of the priority order", () => {
    const tail = HELP_ARTICLE_PRIORITY.slice(-4, -1);
    expect(tail).toEqual(OLD_LEFT_OUT);
  });

  it.each([
    ["How do I let support see my account?", "/troubleshooting/support-access"],
    ["Where is my academy's data stored?", "/privacy-and-data/where-data-is-stored"],
    ["How do I turn off analytics cookies?", "/privacy-and-data/cookies-and-analytics"],
    ["How do I invite a family?", "/people-and-families/families"],
    ["How do I refund a payment?", "/payments-and-invoices/refunds"],
    ["How do I get the app?", "/mobile-app/getting-the-app"],
  ])("en: %s finds %s among the sent articles", (q, path) => {
    const r = retrieveHelp(helpIndex("en"), q);
    expect(r.fallback).toBe(false);
    expect(articlePaths(r.text)).toContain(path);
  });

  it.each([
    ["كيف أمنح فريق الدعم إمكانية الوصول إلى حسابي؟", "/troubleshooting/support-access"],
    ["كيف أدعو عائلة؟", "/people-and-families/families"],
  ])("ar: %s finds %s among the sent articles", (q, path) => {
    expect(articlePaths(helpContext("ar", q))).toContain(path);
  });

  it("ru: a question finds its in-product help page", () => {
    const r = retrieveHelp(helpIndex("ru"), "Как пригласить семью?");
    expect(r.fallback).toBe(false);
    expect(r.titles[0]).toMatch(/Семьи/);
  });

  it.each(["en", "ar", "ru"] as const)(
    "%s: what one question gets is a few whole sections within the budget, never the whole corpus",
    (l) => {
      for (const q of ["How do I invite a family?", "how do I do it?", "كيف أدعو عائلة؟"]) {
        const r = retrieveHelp(helpIndex(l), q);
        const text = r.text ?? "";
        expect(text.length).toBeGreaterThan(0);
        expect(text.length).toBeLessThan(HELP_CORPUS[l].length / 4);
        expect(r.titles.length).toBeLessThanOrEqual(HELP_MAX_SECTIONS);
        // Only the first section may go over the budget, and only alone.
        expect(r.titles.length === 1 || r.tokens <= HELP_TOKEN_BUDGET).toBe(true);
        for (const s of splitHelpCorpus(text)) expect(HELP_CORPUS[l]).toContain(s);
      }
    },
  );
});
