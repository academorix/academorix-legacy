import { stegaClean } from "next-sanity";

import { localePath } from "@/src/functions/i18n/locale.function";
import {
  getAll,
  getSiteSettings,
  hiddenPaths,
  isHiddenPath,
  pathOf,
} from "@/src/constants/marketing/content";
import { getSiteFacts } from "@/src/functions/marketing/facts.function";
import { FACTS_LABELS } from "@/src/functions/marketing/facts-labels.function";
import { llmsFullTxt, pageText, type FullPage } from "@/src/functions/marketing/llms-full.function";
import { absoluteUrl } from "@/src/functions/marketing/site.function";

/** Prerendered with the pages; a content change in Sanity revalidates it through its tags. */
export const dynamic = "force-static";

/**
 * `/llms-full.txt` (SEO-T13): `/llms.txt` and then the words of every public page (the pages,
 * the roles and organisations, the sports), in English, read from the same documents the pages
 * render. Hidden and noindex pages are left out, as in `/llms.txt`. Nothing personal.
 */
export async function GET(): Promise<Response> {
  const [facts, settings, pages, solutions, sports] = await Promise.all([
    getSiteFacts("en"),
    getSiteSettings("en"),
    getAll("page", "en"),
    getAll("solution", "en"),
    getAll("sport", "en"),
  ]);
  const hidden = hiddenPaths(settings);
  const full: FullPage[] = [...pages, ...solutions, ...sports]
    .filter((d) => !d.seo.noIndex && !isHiddenPath(pathOf(d), hidden))
    .map((d) => ({
      title: stegaClean(d.title),
      url: absoluteUrl(localePath(pathOf(d), "en")),
      description: stegaClean(d.seo.description ?? ""),
      text: pageText(stegaClean(d.sections)),
    }));
  const body = llmsFullTxt(facts, FACTS_LABELS.en, full);
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
