import { notFound } from "next/navigation";

import { DEV_ROOT } from "@/src/functions/developers";
import { developerMarkdown } from "@/src/functions/developers-markdown";
import { isLang } from "@/src/functions/i18n.function";
import { markdownOf } from "@/src/functions/markdown";
import { pageNoindex } from "@/src/functions/page-facts";
import { source } from "@/src/functions/source.function";

/**
 * "View as Markdown" (Help canvas v3 Shortcuts; CTO docs bar 29 Nov): every article's Markdown at
 * its own address plus `.md` (`/en/academorix/attendance/registers.md`), rewritten here by
 * next.config.mjs. Fumadocs MDX writes the processed Markdown at build (`includeProcessedMarkdown`,
 * source.config.ts); each file is prerendered and served as a static file, like the pages. A
 * developer page names catalogue parts (`<ApiParams operation="…" />`); lib/developers-markdown.ts
 * draws them as Markdown, so its address carries the endpoints, fields and events, not the tags.
 */
export const dynamic = "force-static";
export const revalidate = false;
export const dynamicParams = false;

export function generateStaticParams() {
  return source
    .generateParams("slug", "lang")
    .filter((p) => Array.isArray(p.slug) && p.slug.length > 0);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ lang: string; slug: string[] }> },
) {
  const { lang, slug } = await params;
  if (!isLang(lang)) notFound();
  const page = source.getPage(slug, lang);
  if (!page) notFound();
  const processed = await page.data.getText("processed");
  const body = markdownOf({
    title: page.data.title,
    description: page.data.description,
    text: `/${slug[0]}` === DEV_ROOT ? developerMarkdown(processed, lang) : processed,
  });
  // A by-invitation product's Markdown stays out of search engines like its page (ACA-2691).
  return new Response(body, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      ...(pageNoindex(page.data, slug) ? { "X-Robots-Tag": "noindex" } : {}),
    },
  });
}
