// Academorix file contract:
// Purpose: page, part of this unit.
// Boundary: what page declares and nothing the rest of this unit owns.
// Runtime: isomorphic
// Governing contract: docs/plans/member-standard-2026-11.md

import { Callout } from "fumadocs-ui/components/callout";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BrandIllustration } from "@/components/brand-illustration";
import { getMDXComponents } from "@/src/modules/articles/components/mdx";
import { COPY } from "@/src/modules/site/functions/copy.function";
import { isLang, LANGS, type Lang } from "@/src/modules/site/functions/i18n.function";
import { pageMetadata } from "@/src/modules/site/functions/seo.function";
import { isTranslated, source } from "@/src/modules/articles/functions/source.function";

type Props = { params: Promise<{ lang: string; slug?: string[] }> };

/** Every article in every language, prerendered (English stands in for a missing translation). */
export function generateStaticParams() {
  return source.generateParams("slug", "lang");
}

export const dynamicParams = false;

/** The languages a help path is written in (English always). */
function writtenIn(slug: string[] | undefined): Lang[] {
  return LANGS.filter((l) => {
    const p = source.getPage(slug, l);
    return p !== undefined && isTranslated(p, l);
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLang(lang)) notFound();
  const page = source.getPage(slug, lang);
  if (!page) notFound();
  const path = slug?.length ? `/${slug.join("/")}` : "/";
  return pageMetadata({
    lang,
    path,
    title: slug?.length ? page.data.title : undefined,
    description: page.data.description,
    translatedIn: writtenIn(slug),
  });
}

export default async function HelpPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLang(lang)) notFound();
  const page = source.getPage(slug, lang);
  if (!page) notFound();
  const copy = COPY[lang];
  const fallback = !isTranslated(page, lang);
  const home = !slug?.length;
  const MDX = page.data.body;
  // An English article standing in on /ar or /ru reads left to right, marked as English.
  const english = fallback ? ({ dir: "ltr", lang: "en" } as const) : {};

  return (
    <DocsPage full={home} tableOfContent={{ enabled: !home }} toc={page.data.toc}>
      {home ? (
        <header className="flex flex-col-reverse items-start gap-6 sm:flex-row sm:items-center">
          <div className="flex flex-1 flex-col gap-3">
            <DocsTitle className="text-4xl">{copy.heroTitle}</DocsTitle>
            <DocsDescription className="mb-0">{copy.heroBody}</DocsDescription>
          </div>
          <BrandIllustration className="w-40 shrink-0 sm:w-52" name="onboarding" />
        </header>
      ) : (
        <>
          <DocsTitle {...english}>{page.data.title}</DocsTitle>
          <DocsDescription {...english}>{page.data.description}</DocsDescription>
        </>
      )}
      {fallback && <Callout type="info">{copy.fallbackNotice}</Callout>}
      <DocsBody data-fallback={fallback || undefined} {...english}>
        <MDX components={getMDXComponents(lang)} />
      </DocsBody>
    </DocsPage>
  );
}
