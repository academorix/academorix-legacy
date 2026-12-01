import { Callout } from "fumadocs-ui/components/callout";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BrandIllustration } from "@/src/components/brand-illustration/brand-illustration";
import { HelpBand, HomeLists } from "@/src/components/help-home/help-home";
import { getMDXComponents } from "@/src/components/mdx/mdx";
import { COPY } from "@/src/constants/copy.constant";
import { SECTION_ICONS } from "@/src/functions/nav-icons.function";
import { isLang, LANGS, type Lang } from "@/src/functions/i18n.function";
import {
  SectionCards,
  SectionIndex,
  isSection,
  sectionTitle,
} from "@/src/components/section-cards/section-cards";
import { pageMetadata } from "@/src/functions/seo.function";
import { isTranslated, source } from "@/src/functions/source.function";

type Props = { params: Promise<{ lang: string; slug?: string[] }> };

/** Every article in every language, prerendered (English stands in for a missing translation). */
export function generateStaticParams() {
  // The articles, plus each section's own page (a card per article).
  const sections = Object.keys(SECTION_ICONS).flatMap((slug) =>
    LANGS.map((lang) => ({ lang, slug: [slug] })),
  );
  return [...source.generateParams("slug", "lang"), ...sections];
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
  if (!page && slug?.length === 1 && isSection(slug[0])) {
    return pageMetadata({
      lang,
      path: `/${slug[0]}`,
      title: sectionTitle(lang, slug[0]),
      description: COPY[lang].sections[slug[0]],
      translatedIn: [...LANGS],
    });
  }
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
  const copy = COPY[lang];
  if (!page && slug?.length === 1 && isSection(slug[0])) {
    return (
      <DocsPage tableOfContent={{ enabled: false }}>
        <DocsTitle>{sectionTitle(lang, slug[0])}</DocsTitle>
        <DocsDescription>{copy.sections[slug[0]]}</DocsDescription>
        <DocsBody>
          <SectionIndex lang={lang} section={slug[0]} />
        </DocsBody>
      </DocsPage>
    );
  }
  if (!page) notFound();
  const home = !slug?.length;
  // The home is built from the catalogues (section cards, note), so it is never a stand-in.
  const fallback = !home && !isTranslated(page, lang);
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
      {home && <h2 className="sr-only">{copy.browseTitle}</h2>}
      {fallback && <Callout type="info">{copy.fallbackNotice}</Callout>}
      {home ? (
        <>
          <SectionCards lang={lang} />
          <p className="mt-8 text-fd-muted-foreground">{copy.homeNote}</p>
        </>
      ) : null}
      <DocsBody data-fallback={fallback || undefined} {...english}>
        {home ? null : <MDX components={getMDXComponents(lang)} />}
      </DocsBody>
      {/* The editor's Popular and New lists and the "Still need help?" band (ACA-2351). */}
      {home ? (
        <>
          <HomeLists copy={copy} lang={lang} />
          <HelpBand copy={copy} lang={lang} />
        </>
      ) : null}
    </DocsPage>
  );
}
