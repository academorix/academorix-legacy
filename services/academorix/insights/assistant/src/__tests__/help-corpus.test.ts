import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { agentInstructions } from "../modules/chat/functions/instructions.function";
import { specialTerms } from "../modules/capabilities/functions/checks.function";
import { helpCorpus, wantsHelp } from "../modules/help/functions/help.function";
import { HELP_CORPUS } from "../modules/assistant/generated/help-corpus";
import { readHelpArticles, splitFrontmatter } from "../../../../../scripts/help-articles";
import {
  buildHelpCorpus,
  helpArticleSection,
  HELP_CORPUS_MAX,
  HELP_LOCALES,
  looksLikeHowTo,
  mdxToHelpLines,
} from "../modules/help/functions/help-corpus-build.function";
import { NO_PROFILE } from "../modules/chat/functions/profile.function";

/*
 * The help corpus (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 7): public help only (the
 * catalogs' in-product help and the Help Centre articles in apps/academorix/help/src/content/docs), current with
 * both (run `pnpm --filter @academorix/backend help-corpus:gen` when this fails), within the
 * engine's 120 000-character limit, with no special-category words.
 */

const here = dirname(fileURLToPath(import.meta.url));
const catalog = (l: string) =>
  JSON.parse(
    readFileSync(
      resolve(here, `../../../../../packages/figentra/i18n/assets/lang/${l}.json`),
      "utf8",
    ),
  ) as Record<string, unknown>;
const exclude = (t: string) => specialTerms(t).length > 0;
const root = resolve(here, "../../../../..");

describe("generated help corpus", () => {
  it.each(HELP_LOCALES)("%s is current with the catalog and the Help Centre articles", (l) => {
    expect(HELP_CORPUS[l]).toBe(buildHelpCorpus(catalog(l), exclude, readHelpArticles(root, l)));
  });

  it("holds every English Help Centre article the filters keep, none cut off by the limit", () => {
    const articles = readHelpArticles(root, "en");
    expect(articles.length).toBeGreaterThan(20);
    const kept = articles.filter((a) => helpArticleSection(a, exclude) !== null);
    for (const a of kept) expect(HELP_CORPUS.en).toContain(`Help Centre article: ${a.url}`);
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
