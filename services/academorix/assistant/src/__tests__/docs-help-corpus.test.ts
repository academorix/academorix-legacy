import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  assistantOptOuts,
  readHelpArticles,
  splitFrontmatter,
} from "../../../../scripts/help-articles";
import { specialTerms } from "../modules/capabilities/functions/checks.function";
import {
  articlePath,
  buildDocsHelpCorpus,
  docsHelpArticle,
  DOCS_ARTICLE_MAX,
} from "../modules/ai_consent/functions/docs-help-build";
import { DOCS_HELP_CORPUS } from "../modules/assistant/generated/docs-help-corpus";
import { HELP_LOCALES } from "../modules/help/functions/help-corpus-build.function";

/*
 * The Help Centre Assistant's corpus (ACA-2732): the public Help Centre articles only, current with
 * apps/academorix/docs/src/content/docs (run `pnpm --filter @academorix/backend help-corpus:gen` when this fails),
 * every article with `assistant: false` left out in every language, and no special-category word,
 * contact detail or record id in what the model may read.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../..");
const content = join(root, "apps/academorix/docs/src/content/docs");
const exclude = (t: string) => specialTerms(t).length > 0;

/** Every .mdx file under the Help Centre's content folder, relative to it. */
function mdxFiles(dir: string, prefix = ""): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return mdxFiles(path, `${prefix}${name}/`);
    return name.endsWith(".mdx") ? [`${prefix}${name}`] : [];
  });
}

/** The page of a content file: `getting-started/front-desk.ar.mdx` → `/getting-started/front-desk`. */
const pageOf = (file: string) => {
  const stemmed = file.replace(/(?:\.(?:ar|ru))?\.mdx$/, "").replace(/(^|\/)index$/, "");
  return stemmed ? `/${stemmed}` : "/";
};

const optedOutFiles = mdxFiles(content).filter(
  (f) => splitFrontmatter(readFileSync(join(content, f), "utf8")).data.assistant === "false",
);

describe("generated Help Centre Assistant corpus", () => {
  it("is current with the Help Centre articles", () => {
    const articles = {
      en: readHelpArticles(root, "en"),
      ar: readHelpArticles(root, "ar"),
      ru: readHelpArticles(root, "ru"),
    };
    expect(DOCS_HELP_CORPUS).toEqual(
      buildDocsHelpCorpus(articles, exclude, assistantOptOuts(root)),
    );
  });

  it("holds the English articles, each once, each a real Help Centre page", () => {
    expect(DOCS_HELP_CORPUS.en.length).toBeGreaterThan(20);
    for (const l of HELP_LOCALES) {
      const paths = DOCS_HELP_CORPUS[l].map((a) => a.path);
      expect(new Set(paths).size).toBe(paths.length);
      for (const p of paths) {
        const file = p === "/" ? "index" : p.slice(1);
        const exists =
          existsSync(join(content, `${file}.mdx`)) || existsSync(join(content, file, "index.mdx"));
        expect([p, exists]).toEqual([p, true]);
      }
    }
  });

  it("leaves out every article with assistant: false, in every language", () => {
    expect(optedOutFiles.length).toBeGreaterThan(0);
    const opted = new Set(optedOutFiles.map(pageOf));
    expect(assistantOptOuts(root)).toEqual(opted);
    for (const l of HELP_LOCALES)
      for (const a of DOCS_HELP_CORPUS[l])
        expect([a.path, opted.has(a.path)]).toEqual([a.path, false]);
  });

  it.each(HELP_LOCALES)("%s holds only public help text the model may read", (l) => {
    for (const a of DOCS_HELP_CORPUS[l]) {
      expect(a.title.trim()).not.toBe("");
      expect(a.text.length).toBeGreaterThan(0);
      expect(a.text.length).toBeLessThanOrEqual(DOCS_ARTICLE_MAX);
      expect(specialTerms(`${a.title}\n${a.text}`)).toEqual([]);
      expect(a.text).not.toMatch(/\{[A-Za-z0-9_]+\}/);
      expect(a.text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      expect(a.text).not.toMatch(/\b(usr|ath|per|ten|tnt|inv)_[A-Za-z0-9]{6,}/);
    }
  });
});

describe("the build", () => {
  it("reads the page from an article address, in any of the three languages", () => {
    expect(articlePath("https://help.academorix.com/en/getting-started/owners")).toBe(
      "/getting-started/owners",
    );
    expect(articlePath("https://help.academorix.com/ar")).toBe("/");
    expect(articlePath("https://help.academorix.com/ru/safety/")).toBe("/safety");
    expect(articlePath("https://help.academorix.com/fr/x")).toBeNull();
    expect(articlePath("http://help.academorix.com/en/x")).toBeNull();
    expect(articlePath("https://help.academorix.com/en/x?y=1")).toBeNull();
  });

  it("keeps the description and body lines, cut on a whole line at the limit", () => {
    const long = Array.from({ length: 400 }, (_, i) => `Line ${i} about registers.`).join("\n\n");
    const a = docsHelpArticle({
      title: "Registers",
      description: "Take a register.",
      body: long,
      url: "https://help.academorix.com/en/schedule-and-attendance/registers",
    });
    expect(a?.path).toBe("/schedule-and-attendance/registers");
    expect(a?.text.startsWith("Take a register.\nLine 0 about registers.")).toBe(true);
    expect(a?.text.length).toBeLessThanOrEqual(DOCS_ARTICLE_MAX);
    expect(a?.text.endsWith("about registers.")).toBe(true);
  });

  it("leaves out an article whose title holds a special-category word, and lines that do", () => {
    const url = "https://help.academorix.com/en/x";
    expect(
      docsHelpArticle({ title: "Medical cards", body: "Shown to coaches.", url }, exclude),
    ).toBeNull();
    const kept = docsHelpArticle(
      {
        title: "Check-in",
        body: "Scan the code at the gate.\n\nThe medical card shows allergies.\n\nWrite to help@academorix.com.",
        url,
      },
      exclude,
    );
    expect(kept?.text).toBe("Scan the code at the gate.");
  });

  it("an opted-out page stays out of every language", () => {
    const a = (lang: string) => ({
      title: "Front desk",
      body: "Check families in.",
      url: `https://help.academorix.com/${lang}/getting-started/front-desk`,
    });
    const built = buildDocsHelpCorpus(
      { en: [a("en")], ar: [a("ar")], ru: [a("ru")] },
      exclude,
      new Set(["/getting-started/front-desk"]),
    );
    expect(built).toEqual({ en: [], ar: [], ru: [] });
  });
});
