/**
 * The public pages of the help corpus (ADR 0083 A1), read from the same sources and filters as the
 * assistant's help-corpus generator. Shared by the corpus builder (build-corpus.ts, which writes
 * the R2 objects) and the retrieval eval (eval-retrieval.ts, which embeds the same objects), so
 * the eval scores the corpus AI Search will index and nothing else.
 *
 *   - the landing's published pages (apps/web LAND_DOCS, `noIndex` pages left out), their text
 *     read by `buildPublicHelpCorpus` (services/insights/assistant/public-help-build.ts);
 *   - the Help Centre articles in every language they exist in (`readHelpArticles`,
 *     `helpArticleLines`; `assistant: false` articles left out in every language);
 *   - the legal pages and the Help Centre's privacy section as a title and a link only;
 *   - lines with special-category words dropped (`specialTerms`), as in both generators, and lines
 *     with an email address, a phone number or a prefixed id dropped (the site's own contact
 *     lines), as the Help Centre generator already does for emails.
 * src/corpus.ts then refuses any page outside the corpus locales (en and ar only, ADR 0083 A2
 * corpus rule; the Help Centre's other languages are listed here and refused there, so the
 * manifest shows them), outside the allow-list or carrying personal data.
 *
 * Needs no secret and no network.
 */
import type { PageDoc } from "../../../../apps/academorix/landing/src/constants/marketing/content/schema";
import { LAND_DOCS } from "../../../../apps/academorix/landing/src/constants/marketing/content/docs/land/index";
import {
  CHILD_SAFETY,
  LEGAL,
} from "../../../../apps/academorix/landing/src/constants/marketing/content/docs/legal.constant";
import {
  HELP_LOCALES,
  helpArticleLines,
  helpArticlePath,
} from "../../../../services/academorix/assistant/src/modules/help/functions/help-corpus-build.function";
import { buildPublicHelpCorpus } from "../../../../services/academorix/assistant/src/modules/help/functions/public-help-build.function";
import { specialTerms } from "../../../../services/platform/service-kit/special-terms";
import { assistantOptOuts, readHelpArticles } from "../../../../services/scripts/help-articles";
import type { CorpusPage } from "../src/corpus";
import { findPersonalData } from "../src/scrub";
import { isLinkOnly } from "../src/sources";

const LANDING = "https://academorix.com";
const exclude = (t: string) => specialTerms(t).length > 0 || findPersonalData(t).length > 0;

/**
 * Every public page the corpus may hold, before src/corpus.ts applies the allow-list and the
 * personal-data refusal.
 *
 * @param root - the repository root (the Help Centre articles and opt-outs are read from it).
 * @returns the pages, landing first, then the legal pages, then the Help Centre per language.
 */
export function collectPublicPages(root: string): CorpusPage[] {
  const pages: CorpusPage[] = [];

  // The landing: every published page (English; the landing's translations are a follow-up).
  for (const doc of LAND_DOCS) {
    if (doc._type !== "page") continue;
    const page = doc as PageDoc;
    if (page.seo?.noIndex) continue;
    const url = `${LANDING}${page.path === "/" ? "/" : page.path}`;
    const text = isLinkOnly(url) ? "" : buildPublicHelpCorpus([page], exclude);
    pages.push({
      source: "landing",
      locale: "en",
      url,
      title: page.title,
      lines: text.split("\n").slice(1),
    });
  }

  // The legal pages: a title and a link only (the child safety standards once, wherever listed).
  const legal = new Map([...LEGAL, CHILD_SAFETY].map((doc) => [doc.slug, doc]));
  for (const doc of legal.values()) {
    pages.push({
      source: "landing",
      locale: "en",
      url: `${LANDING}/legal/${doc.slug}`,
      title: doc.title,
      lines: [],
    });
  }

  // The Help Centre, in each language it is written in.
  const optOuts = assistantOptOuts(root);
  for (const locale of HELP_LOCALES) {
    for (const article of readHelpArticles(root, locale)) {
      if (optOuts.has(helpArticlePath(article.url))) continue;
      if (isLinkOnly(article.url)) {
        pages.push({ source: "help", locale, url: article.url, title: article.title, lines: [] });
        continue;
      }
      const kept = helpArticleLines(article, exclude);
      if (!kept) continue;
      pages.push({
        source: "help",
        locale,
        url: article.url,
        title: kept.title,
        lines: kept.lines,
      });
    }
  }

  return pages;
}
