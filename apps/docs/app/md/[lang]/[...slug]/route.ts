import { notFound } from "next/navigation";

import { isLang } from "@/lib/i18n";
import { markdownOf } from "@/lib/markdown";
import { source } from "@/lib/source";

/**
 * "View as Markdown" (Help canvas v3 Shortcuts; CTO docs bar 29 Nov): every article's Markdown at
 * its own address plus `.md` (`/en/academorix/attendance/registers.md`), rewritten here by
 * next.config.mjs. Fumadocs MDX writes the processed Markdown at build (`includeProcessedMarkdown`,
 * source.config.ts); each file is prerendered and served as a static file, like the pages.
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
  const body = markdownOf({
    title: page.data.title,
    description: page.data.description,
    text: await page.data.getText("processed"),
  });
  return new Response(body, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
