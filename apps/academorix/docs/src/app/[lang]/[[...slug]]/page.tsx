import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/notebook/page";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DevelopersHome } from "@/src/components/brand-illustration/developer-parts";
import { HelpHome } from "@/src/components/help-home/help-home";
import { ProductHome } from "@/src/components/brand-illustration/product-home";
import { getMDXComponents } from "@/src/components/mdx/mdx";
import { PageRail } from "@/src/components/brand-illustration/page-rail";
import { Callout } from "@/src/components/parts/parts";
import { ReadingProgress } from "@/src/components/brand-illustration/reading-progress";
import { ReviewBanner } from "@/src/components/brand-illustration/review-banner";
import { StatusBadge, UpdatedBadge } from "@/src/components/brand-illustration/status-badge";
import { COPY } from "@/src/constants/copy.constant";
import { pageFacts, pageNoindex } from "@/src/functions/page-facts";
import { blocksProduction, parseStanding } from "@/src/functions/publish-gate";
import { absoluteUrl, BUILD_DAY, INDEXABLE } from "@/src/functions/site.function";
import { readingMinutes } from "@/src/functions/reading";
import { isProduct } from "@/src/functions/guides.function";
import { isLang, LANGS, type Lang } from "@/src/functions/i18n.function";
import { SectionIndex, sectionTitle } from "@/src/components/section-cards/section-cards";
import { helpFolderPaths, isHelpFolder } from "@/src/constants/catalog.constant";
import { pageMetadata } from "@/src/functions/seo.function";
import { isTranslated, source } from "@/src/functions/source.function";
import { DEV_COPY } from "@/src/functions/developers-copy";
import { DEV_ROOT } from "@/src/functions/developers";

/** The Developers tab's own page (`/developers`): its home, built from the API catalogue. */
const isDevelopersHome = (path: string) => `/${path}` === DEV_ROOT;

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
    if (isDevelopersHome(path))
      return pageMetadata({
        lang,
        path: DEV_ROOT,
        title: DEV_COPY[lang].home.title,
        description: DEV_COPY[lang].home.lede,
        translatedIn: [...LANGS],
      });
    return pageMetadata({
      lang,
      path: `/${path}`,
      title: sectionTitle(lang, path),
      description: folderLine(lang, path),
      translatedIn: [...LANGS],
      noindex: pageNoindex(null, slug),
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
    noindex: pageNoindex(page.data, slug),
    updated: slug?.length ? page.data.updated : undefined,
  });
}

export default async function HelpPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLang(lang)) notFound();
  const page = source.getPage(slug, lang);
  const copy = COPY[lang];
  if (!page && isHelpFolder(slug)) {
    const path = slug.join("/");
    if (isDevelopersHome(path))
      return (
        <DocsPage data-product="developers" tableOfContent={{ enabled: false }}>
          <DevelopersHome lang={lang} />
        </DocsPage>
      );
    // A product's own page (its tab): the HelpProductLanding board (ACA-2681). A section's own page
    // stays the card-per-article list below.
    if (!path.includes("/"))
      return (
        <DocsPage data-product={path} tableOfContent={{ enabled: false }}>
          <ProductHome lang={lang} product={path} />
        </DocsPage>
      );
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

  const facts = home ? null : pageFacts(page.data, lang, slug);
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
    url: page.url,
  });

  return (
    <DocsPage
      data-help-home={home || undefined}
      data-product={slug?.[0]}
      footer={{ enabled: !home }}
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
        // The help home (Help Centre style v2): its own hero, map, roles and lists, no sidebar.
        <HelpHome lang={lang} />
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
          {fallback && (
            <Callout kind="note" lang={lang}>
              {copy.fallbackNotice}
            </Callout>
          )}
          <DocsBody data-fallback={fallback || undefined} {...english}>
            <MDX components={mdx} />
          </DocsBody>
        </>
      )}
    </DocsPage>
  );
}
