import {
  getAll,
  getSiteSettings,
  hiddenPaths,
  isHiddenPath,
  pathOf,
} from "@/lib/marketing/content";
import type { AnyDoc } from "@/lib/marketing/content/schema";
import { LLMS_SUMMARY, llmsTxt } from "@/lib/marketing/llms";
import { SITE_NAME, SITE_URL } from "@/lib/marketing/site";

/**
 * `/llms.txt` — the public site's map for language models (lib/marketing/llms.ts), from the same
 * indexable documents as the sitemap (English, the canonical language). Legal documents are listed
 * as links; nothing from the app, sign-in or an academy.
 */
export const revalidate = 3600;

export async function GET(): Promise<Response> {
  const [pages, sports, solutions, resources, legal, settings] = await Promise.all([
    getAll("page"),
    getAll("sport"),
    getAll("solution"),
    getAll("resource"),
    getAll("legal"),
    getSiteSettings(),
  ]);
  const hidden = hiddenPaths(settings);
  const docs = (list: readonly AnyDoc[]) =>
    list
      .filter((d) => !d.seo.noIndex && !isHiddenPath(pathOf(d), hidden))
      .map((d) => ({
        title: d.title,
        path: pathOf(d),
        description: d.seo.description ?? null,
      }));
  const body = llmsTxt({
    siteName: SITE_NAME,
    siteUrl: SITE_URL,
    summary: LLMS_SUMMARY,
    sections: [
      { title: "Pages", docs: docs(pages) },
      { title: "Sports", docs: docs(sports) },
      { title: "Solutions", docs: docs(solutions) },
      { title: "Resources", docs: docs(resources) },
      { title: "Legal", docs: docs(legal) },
    ],
  });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
