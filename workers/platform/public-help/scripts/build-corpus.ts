/**
 * Build the public help corpus for the R2 bucket that AI Search indexes (ADR 0083 A1), from the
 * same sources and filters as the assistant's help-corpus generator:
 *
 *   - the landing's published pages (apps/web LAND_DOCS, `noIndex` pages left out), their text
 *     read by `buildPublicHelpCorpus` (services/insights/assistant/public-help-build.ts);
 *   - the Help Centre articles in every language they exist in (`readHelpArticles`,
 *     `helpArticleLines`; `assistant: false` articles left out in every language);
 *   - the legal pages and the Help Centre's privacy section as a title and a link only;
 *   - lines with special-category words dropped (`specialTerms`), as in both generators, and lines
 *     with an email address, a phone number or a prefixed id dropped (the site's own contact
 *     lines), as the Help Centre generator already does for emails;
 * src/corpus.ts then refuses any page outside the allow-list or carrying personal data.
 *
 *   pnpm --filter @academorix/public-help-worker corpus:build -- --out <empty folder>
 *
 * Writes `<out>/<key>` for every object and `<out>/manifest.json` (keys, URLs, refusals); uploads
 * nothing. The upload to R2 is an apply step (README.md). Needs no secret and no network.
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { PageDoc } from "../../../../apps/web/lib/marketing/content/schema";
import { LAND_DOCS } from "../../../../apps/web/lib/marketing/content/docs/land/index";
import { CHILD_SAFETY, LEGAL } from "../../../../apps/web/lib/marketing/content/docs/legal";
import {
  HELP_LOCALES,
  helpArticleLines,
  helpArticlePath,
} from "../../../../services/insights/assistant/help-corpus-build";
import { buildPublicHelpCorpus } from "../../../../services/insights/assistant/public-help-build";
import { specialTerms } from "../../../../services/lib/special-terms";
import { assistantOptOuts, readHelpArticles } from "../../../../services/scripts/help-articles";
import { buildCorpus, type CorpusPage } from "../src/corpus";
import { findPersonalData } from "../src/scrub";
import { isLinkOnly } from "../src/sources";

const LANDING = "https://academorix.com";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const exclude = (t: string) => specialTerms(t).length > 0 || findPersonalData(t).length > 0;

const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? process.argv[outArg + 1] : undefined;
if (!out) {
  process.stderr.write("usage: build-corpus.ts --out <empty folder>\n");
  process.exit(2);
}
const outDir = resolve(out);
mkdirSync(outDir, { recursive: true });
if (readdirSync(outDir).length) {
  process.stderr.write(`${outDir} is not empty; give a fresh folder\n`);
  process.exit(2);
}

const pages: CorpusPage[] = [];

// The landing: every published page (English; the landing's translations join with A2's eval).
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
    pages.push({ source: "help", locale, url: article.url, title: kept.title, lines: kept.lines });
  }
}

const corpus = buildCorpus(pages);
for (const o of corpus.objects) {
  const file = join(outDir, o.key);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, o.body);
}
writeFileSync(
  join(outDir, "manifest.json"),
  `${JSON.stringify(
    {
      objects: corpus.objects.map(({ key, url, title, locale, source, linkOnly, body }) => ({
        key,
        url,
        title,
        locale,
        source,
        linkOnly,
        bytes: Buffer.byteLength(body),
      })),
      refused: corpus.refused,
    },
    null,
    2,
  )}\n`,
);
process.stdout.write(
  `wrote ${corpus.objects.length} objects to ${outDir} (${corpus.refused.length} refused; see manifest.json)\n`,
);
