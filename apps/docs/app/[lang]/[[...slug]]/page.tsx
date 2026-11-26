import { Callout } from "fumadocs-ui/components/callout";
import { Card, type CardProps } from "fumadocs-ui/components/card";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";

import { englishIf, GuideCard, GuideGrid, GuideTag } from "@/components/guide-cards";
import { GuideFrame } from "@/components/guide-frame";
import { HelpBand, HomeHero, HomeLists } from "@/components/help-home";
import { getMDXComponents } from "@/components/mdx";
import { sectionEntry } from "@/lib/catalog";
import { clipCaption, COPY, guideCount } from "@/lib/copy";
import { guideVisual, isSection, SECTION_SLUGS, sectionOf } from "@/lib/guides";
import { isLang, LANGS, localiseHref, type Lang } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";
import { isTranslated, source } from "@/lib/source";

type Props = { params: Promise<{ lang: string; slug?: string[] }> };

/**
 * Every article in every language (English stands in for a missing translation), and each
 * section's own page (ACA-2351), prerendered.
 */
export function generateStaticParams() {
  return [
    ...source.generateParams("slug", "lang"),
    ...LANGS.flatMap((lang) => SECTION_SLUGS.map((s) => ({ lang, slug: [s] }))),
  ];
}

export const dynamicParams = false;

/** The languages a help path is written in (English always). */
function writtenIn(slug: string[] | undefined): Lang[] {
  return LANGS.filter((l) => {
    const p = source.getPage(slug, l);
    return p !== undefined && isTranslated(p, l);
  });
}

/** A section's page when `slug` names one section and no article (`/en/getting-started`). */
function sectionSlug(slug: string[] | undefined) {
  return slug?.length === 1 && isSection(slug[0]) && !source.getPage(slug) ? slug[0] : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLang(lang)) notFound();
  const section = sectionSlug(slug);
  if (section) {
    const entry = sectionEntry(section, lang);
    if (!entry) notFound();
    return pageMetadata({
      lang,
      path: `/${section}`,
      title: entry.title,
      description: COPY[lang].sections[section],
      // The section page's own words (title, line, card titles) are in every language.
      translatedIn: [...LANGS],
    });
  }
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

/**
 * A section's own page (ACA-2351): its title and line beside its picture, then a card per guide,
 * each with its frame. Linked from the home card, the section's name in the menu and the breadcrumb.
 */
function SectionPage({
  lang,
  section,
}: {
  lang: Lang;
  section: NonNullable<ReturnType<typeof sectionSlug>>;
}) {
  const copy = COPY[lang];
  const entry = sectionEntry(section, lang);
  if (!entry) notFound();
  return (
    <DocsPage full tableOfContent={{ enabled: false }}>
      <header className="grid items-center gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,17.5rem)]">
        <div className="flex min-w-0 flex-col gap-3">
          <DocsTitle>{entry.title}</DocsTitle>
          <DocsDescription className="mb-0">{copy.sections[section]}</DocsDescription>
          <p className="m-0 text-sm text-fd-muted-foreground">
            {guideCount(copy, lang, entry.guides.length)}
          </p>
        </div>
        <GuideFrame kind="picture" name={entry.visual.picture} size="lead" />
      </header>
      <GuideGrid id="help-section-guides" title={copy.guides.inSection}>
        {entry.guides.map((g) => (
          <GuideCard
            guide={g}
            key={g.path}
            meta={g.visual.clip ? <GuideTag>{copy.guides.video}</GuideTag> : null}
          />
        ))}
      </GuideGrid>
      <HelpBand copy={copy} lang={lang} />
    </DocsPage>
  );
}

export default async function HelpPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLang(lang)) notFound();
  const section = sectionSlug(slug);
  if (section) return <SectionPage lang={lang} section={section} />;
  const page = source.getPage(slug, lang);
  if (!page) notFound();
  const copy = COPY[lang];
  const fallback = !isTranslated(page, lang);
  const home = !slug?.length;
  const MDX = page.data.body;
  // An English article standing in on /ar or /ru reads left to right, marked as English.
  const english = englishIf(fallback);
  const visual = home ? undefined : guideVisual(page.url);

  // On the home, a section card opens the section's own page (its href names the section's first
  // guide, so the card still works where section pages are not built).
  const homeCard = ({ href, ...props }: CardProps) => {
    const s = href ? sectionOf(href) : undefined;
    return <Card href={localiseHref(s ? `/${s}` : href, lang)} {...props} />;
  };

  // The home's section cards share the guide grid: three a row on a desktop, as Popular and New.
  const homeCards = ({ children }: { children?: ReactNode }) => (
    <div className="help-guide-grid not-prose">{children}</div>
  );

  return (
    <DocsPage full={home} tableOfContent={{ enabled: !home }} toc={page.data.toc}>
      {home ? (
        <HomeHero copy={copy} />
      ) : (
        <>
          <DocsTitle {...english}>{page.data.title}</DocsTitle>
          <DocsDescription {...english}>{page.data.description}</DocsDescription>
          {visual ? (
            <figure className="not-prose m-0 flex max-w-[40rem] flex-col gap-2">
              <GuideFrame
                clip={visual.clip}
                kind={visual.frame}
                name={visual.picture}
                size="lead"
              />
              <figcaption className="flex flex-wrap items-center gap-2 text-sm text-fd-muted-foreground">
                {visual.clip ? (
                  <>
                    <GuideTag>{copy.guides.video}</GuideTag>
                    {clipCaption(copy, visual.clip)}
                  </>
                ) : (
                  copy.guides.screenshotSoon
                )}
              </figcaption>
            </figure>
          ) : null}
        </>
      )}
      {home && <h2 className="sr-only">{copy.browseTitle}</h2>}
      {fallback && <Callout type="info">{copy.fallbackNotice}</Callout>}
      <DocsBody data-fallback={fallback || undefined} {...english}>
        <MDX
          components={getMDXComponents(
            lang,
            home ? { Card: homeCard, Cards: homeCards } : undefined,
            visual,
          )}
        />
      </DocsBody>
      {home ? (
        <>
          <HomeLists copy={copy} lang={lang} />
          <HelpBand copy={copy} lang={lang} />
        </>
      ) : null}
    </DocsPage>
  );
}
