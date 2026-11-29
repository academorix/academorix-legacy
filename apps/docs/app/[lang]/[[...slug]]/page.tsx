import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/notebook/page";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BrandIllustration } from "@/components/brand-illustration";
import { HelpBand, HomeLists } from "@/components/help-home";
import { getMDXComponents } from "@/components/mdx";
import { PageRail } from "@/components/page-rail";
import { Callout } from "@/components/parts";
import { ReadingProgress } from "@/components/reading-progress";
import { ReviewBanner } from "@/components/review-banner";
import { StatusBadge, UpdatedBadge } from "@/components/status-badge";
import { COPY } from "@/lib/copy";
import { pageFacts } from "@/lib/page-facts";
import { blocksProduction, parseStanding } from "@/lib/publish-gate";
import { absoluteUrl, ASSISTANT_URL, BUILD_DAY, INDEXABLE } from "@/lib/site";
import { readingMinutes } from "@/lib/reading";
import { guideVisual, isProduct } from "@/lib/guides";
import { isLang, LANGS, type Lang } from "@/lib/i18n";
import { SectionCards, SectionIndex, sectionTitle } from "@/components/section-cards";
import { helpFolderPaths, isHelpFolder } from "@/lib/catalog";
import { pageMetadata } from "@/lib/seo";
import { isTranslated, source } from "@/lib/source";

type Props = { params: Promise<{ lang: string; slug?: string[] }> };

/** Every article in every language, prerendered (English stands in for a missing translation). */
export function generateStaticParams() {
  // The articles, plus each product's and section's own page (a card per article).
  const sections = helpFolderPaths().flatMap((path) =>
    LANGS.map((lang) => ({ lang, slug: path.split("/") })),
  );
  return [...source.generateParams("slug", "lang"), ...sections];
}

export const dynamicParams = false;

/** A folder page's one line: the product's line on the home, or "Guides in this section". */
function folderLine(lang: Lang, path: string): string {
  const copy = COPY[lang];
  return isProduct(path) ? copy.products[path] : copy.guides.inSection;
}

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
  if (!page && isHelpFolder(slug)) {
    const path = slug.join("/");
    return pageMetadata({
      lang,
      path: `/${path}`,
      title: sectionTitle(lang, path),
      description: folderLine(lang, path),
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
  if (!page && isHelpFolder(slug)) {
    const path = slug.join("/");
    return (
      <DocsPage tableOfContent={{ enabled: false }}>
        <DocsTitle>{sectionTitle(lang, path)}</DocsTitle>
        <DocsDescription>{folderLine(lang, path)}</DocsDescription>
        <DocsBody>
          <SectionIndex lang={lang} path={path} />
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

  const facts = home ? null : pageFacts(page.data, lang);
  // The review-pending banner (preview builds only, CTO ruling 29 Nov): a page the production gate
  // holds back (a new or changed Care, Pay or Shop page still `review: pending`) says so on staging.
  const pending =
    !home &&
    !INDEXABLE &&
    blocksProduction(page.data, page.path, parseStanding(process.env.HELP_EXCUSES_STANDING));
  const minutes = readingMinutes(page.data.structuredData);
  const mdx = getMDXComponents(lang, undefined, {
    surfaces: page.data.appliesTo,
    facts,
    picture: guideVisual(page.url).picture,
  });

  return (
    <DocsPage
      data-product={slug?.[0]}
      full={home}
      tableOfContent={{
        enabled: !home,
        // Under "On this page" (Help Centre style v2): reading progress, then the rail: Updated,
        // Checked, the reading time, the Shortcuts and "Was this page helpful?" (ACA-2690).
        footer: home ? undefined : (
          <>
            <ReadingProgress lang={lang} minutes={minutes} />
            <PageRail
              facts={{
                page: page.url,
                address: absoluteUrl(page.url),
                updated: page.data.updated,
                checked: BUILD_DAY,
                minutes,
                explain: ASSISTANT_URL,
              }}
              lang={lang}
            />
          </>
        ),
      }}
      // The phone folds "On this page" into one card with "2 of 6" and the same progress line.
      tableOfContentPopover={{
        enabled: !home,
        footer: home ? undefined : <ReadingProgress compact lang={lang} minutes={minutes} />,
      }}
      toc={page.data.toc}
    >
      {pending ? <ReviewBanner lang={lang} /> : null}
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
          <div className="help-badges not-prose">
            <StatusBadge kind={facts?.status?.kind} lang={lang} />
            <UpdatedBadge day={page.data.updated} lang={lang} />
          </div>
          <DocsTitle className="help-display-title" {...english}>
            {page.data.title}
          </DocsTitle>
          <DocsDescription className="help-lede" {...english}>
            {page.data.description}
          </DocsDescription>
        </>
      )}
      {home && <h2 className="sr-only">{copy.browseTitle}</h2>}
      {fallback && (
        <Callout kind="note" lang={lang}>
          {copy.fallbackNotice}
        </Callout>
      )}
      {home ? (
        <>
          <SectionCards lang={lang} />
          <p className="mt-8 text-fd-muted-foreground">{copy.homeNote}</p>
        </>
      ) : null}
      <DocsBody data-fallback={fallback || undefined} {...english}>
        {home ? null : <MDX components={mdx} />}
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
