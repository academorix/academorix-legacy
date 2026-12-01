import {
  sitePage,
  siteSeoFor,
  siteText,
  upcomingSiteEvents,
  type SiteLiveData,
  type SiteLiveItem,
  type SiteLocale,
  type SitePage,
} from "@academorix/domain";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound, permanentRedirect } from "next/navigation";

import { NotFoundView } from "@/src/components/not-found/not-found";
import { Section, SiteAnchor } from "@/src/components/sections/sections";
import { siteQuery, type SiteQuery } from "@/src/components/site/ctx";
import { AcademyNotFound } from "@/src/components/site/not-found";
import { generatedGone, generatedMetadata, generatedPage } from "@/src/components/site/generated";
import { SEARCH_PATH } from "@/src/components/site/generated/search";
import { appleBanner } from "@/src/functions/app-links.function";
import { AcademyPage } from "@/src/components/site/page";
import { HoldingPage } from "@/src/components/site/holding";
import { exactLocale } from "@/src/functions/locales.function";
import { LANGUAGE_NAMES, classicLabels, wordsFor } from "@/src/functions/words.function";
import {
  academyFacts,
  academyLd,
  breadcrumbLd,
  coursesLd,
  eventsLd,
  eventsWithFacts,
  ldJson,
  pageTrail,
  trialEventsLd,
  websiteLd,
} from "@/src/functions/ld.function";
import {
  googleVerificationFor,
  languageAlternates,
  movedTo,
  localeEnabled,
  ogLocale,
  pageLocales,
  pageUrl,
  classicShareImage,
  shareCardUrl,
  shareImage,
  siteOrigin,
} from "@/src/functions/seo.function";
import { getLiveData } from "@/src/functions/live.function";
import { isRegistrySport } from "@/src/functions/registry-sport.function";
import {
  currentHolding,
  currentSite,
  requestHost,
  siteIndexable,
  type HoldingSite,
  type PublicSite,
} from "@/src/functions/site.function";
import {
  DEFAULT_SEGMENT,
  NOT_FOUND_VIEW_PATH,
  httpsUrl,
  localeFor,
  localizeHref,
  pathFrom,
} from "@/src/functions/site-url.function";

/*
 * Every page of every academy site (ADR-0021): host → published document → the page at this
 * path, in the visited language. Rendered per request (the host decides the academy).
 */

type Props = { params: Promise<{ locale: string; path?: string[] }> };

/** The page itself also reads the query: the live sections' filters and the gallery's page. */
type PageProps = Props & {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

interface Resolved {
  found: PublicSite;
  page: SitePage;
  locale: SiteLocale;
  fallback: SiteLocale;
}

async function resolve(params: Props["params"]): Promise<Resolved | null> {
  const { locale: segment, path } = await params;
  const found = await currentSite();
  if (!found) return null;
  const fallback = found.site.defaultLocale;
  const locale = localeFor(segment, fallback);
  const page = sitePage(found.site, pathFrom(path));
  if (!locale || !page) return null;
  // A revamped site serves only the languages its document enables (`doc.locales`).
  if (!localeEnabled(found.v2?.locales, locale, fallback)) return null;
  // A host under an apex the sites have left answers a permanent redirect to the primary host.
  const target = movedTo(
    found,
    await requestHost(),
    localizeHref(page.path, locale, segment === DEFAULT_SEGMENT ? locale : fallback),
  );
  if (target) permanentRedirect(target);
  return { found, page, locale, fallback };
}

/**
 * A generated page of a revamped site (components/site/generated): asked only when the document
 * has no page at the path. Same host, language and moved-apex rules as a written page.
 */
async function generated(params: Props["params"], searchParams?: PageProps["searchParams"]) {
  const { locale: segment, path } = await params;
  const found = await currentSite();
  if (!found?.v2) return null;
  const locale = localeFor(segment, found.site.defaultLocale);
  if (!locale || !localeEnabled(found.v2.locales, locale, found.site.defaultLocale)) return null;
  const query = siteQuery(await searchParams);
  return { found, locale, path: pathFrom(path), host: await requestHost(), now: new Date(), query };
}

/**
 * The site and language when the visited path is the not-found view, else null; with the body of
 * the page the site still explains at `?from=` (the Worker's 404 fill names the visited path).
 */
async function notFoundView(
  params: Props["params"],
  searchParams?: PageProps["searchParams"],
): Promise<{
  found: PublicSite;
  locale: SiteLocale;
  gone: { body: ReactNode; metadata: Metadata } | null;
} | null> {
  const { locale: segment, path } = await params;
  if (pathFrom(path) !== NOT_FOUND_VIEW_PATH) return null;
  const found = await currentSite();
  const locale = found ? localeFor(segment, found.site.defaultLocale) : null;
  if (!found || !locale) return null;
  if (!localeEnabled(found.v2?.locales, locale, found.site.defaultLocale)) return null;
  const raw = (await searchParams)?.from;
  const from = typeof raw === "string" ? raw : null;
  const gone =
    found.v2 && from && /^\/[^/]/.test(from) && from.length <= 200
      ? await generatedGone({
          found,
          locale,
          path: from,
          host: await requestHost(),
          now: new Date(),
        })
      : null;
  return { found, locale, gone };
}

/**
 * A site that is not live (coming soon, password, maintenance: Website → Visibility): its holding
 * page on every path, in the visited language; null when the site is live or the host unknown. A
 * host under an apex the sites have left moves to the primary host first, as a site's pages do.
 */
async function holding(
  params: Props["params"],
  searchParams?: PageProps["searchParams"],
): Promise<{ held: HoldingSite; locale: SiteLocale; path: string; query: SiteQuery } | null> {
  const held = await currentHolding();
  if (!held) return null;
  const { locale: segment, path } = await params;
  const fallback = held.academy.defaultLocale;
  const locale = localeFor(segment, fallback);
  if (!locale) return null;
  const visited = pathFrom(path);
  const target = movedTo(
    held,
    await requestHost(),
    localizeHref(visited, locale, segment === DEFAULT_SEGMENT ? locale : fallback),
  );
  if (target) permanentRedirect(target);
  return { held, locale, path: visited, query: siteQuery(await searchParams) };
}

/** The holding page is never indexed; the tab names the academy and the page's own title. */
function holdingMetadata(h: { held: HoldingSite; locale: SiteLocale }): Metadata {
  const w = wordsFor(h.held.words, h.locale).frame.holding;
  const title =
    h.held.mode === "password"
      ? w.passwordTitle
      : h.held.mode === "maintenance"
        ? w.maintenanceTitle
        : w.comingTitle;
  return {
    title: `${title} · ${h.held.academy.name}`,
    robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  };
}

/** A miss: never indexed; on a known site the tab still says where the visitor is. */
async function notFoundMetadata(params: Props["params"]): Promise<Metadata> {
  const robots = { index: false, follow: false };
  const found = await currentSite();
  if (!found) return { robots };
  const asked = localeFor((await params).locale, found.site.defaultLocale);
  // A language the document switched off is drawn in the default one (as the layout does).
  const locale =
    asked && localeEnabled(found.v2?.locales, asked, found.site.defaultLocale) ? asked : null;
  const labels = wordsFor(found.words, locale ?? found.site.defaultLocale).labels;
  return { title: `${labels.notFoundTitle} · ${found.academy.name}`, robots };
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const held = await holding(params);
  if (held) return holdingMetadata(held);
  const view = await notFoundView(params, searchParams);
  if (view?.gone) return view.gone.metadata;
  const r = await resolve(params);
  if (!r) {
    const g = await generated(params);
    const meta = g ? await generatedMetadata(g) : null;
    const gone = !meta && g ? await generatedGone(g) : null;
    return meta ?? gone?.metadata ?? notFoundMetadata(params);
  }
  const { found, page, locale, fallback } = r;
  const seo = siteSeoFor(found.site, page, locale);
  // Every absolute URL is on the primary host, whichever host was asked (audit C1).
  const origin = siteOrigin(found.primaryHost);
  const url = pageUrl(origin, page.path, locale, fallback);
  // The academy's own share image, else this page's generated card (SEO-T09) on a revamped site;
  // a classic site keeps its logo / fallback mark and no alt, so its document does not change.
  const image = found.v2
    ? shareImage({
        ogImageKey: seo.ogImageKey,
        ogImage: httpsUrl(seo.ogImage),
        generated: shareCardUrl({
          origin,
          path: page.path,
          locale,
          publishedAt: found.publishedAt,
        }),
        origin,
      })
    : classicShareImage({
        ogImageKey: seo.ogImageKey,
        ogImage: httpsUrl(seo.ogImage),
        logo: httpsUrl(found.academy.logoUrl),
        origin,
      });
  const languages = pageLocales(page, fallback, found.v2?.locales);
  const googleCode = googleVerificationFor({
    site: found.site,
    host: await requestHost(),
    primaryHost: found.primaryHost,
    indexable: siteIndexable(),
  });
  return {
    metadataBase: new URL(origin),
    title: seo.title,
    description: seo.description || undefined,
    // Closed when the academy says so, and always outside production (audit C2).
    robots: seo.noIndex || !siteIndexable() ? { index: false, follow: false } : undefined,
    alternates: {
      canonical: url,
      languages: languageAlternates(origin, page, fallback, found.v2?.locales),
    },
    openGraph: {
      type: "website",
      title: seo.title,
      description: seo.description || undefined,
      siteName: found.academy.name,
      locale: ogLocale(locale, found.academy.country),
      alternateLocale: languages
        .filter((l) => l !== locale)
        .map((l) => ogLocale(l, found.academy.country)),
      url,
      images: [
        {
          url: image.url,
          width: image.width,
          height: image.height,
          ...(found.v2 ? { alt: found.academy.name } : {}),
        },
      ],
    },
    twitter: {
      card: image.card,
      title: seo.title,
      description: seo.description || undefined,
      images: [image.url],
    },
    // Google Search Console's HTML-tag verification, on the primary host of an open site only
    // (row SEO-T11; src/functions/seo.function.ts `googleVerificationFor`).
    ...(googleCode ? { verification: { google: googleCode } } : {}),
    // The academy's own app: Safari on an iPhone shows Apple's banner, opening at this page
    // (canvas SiteAppBanner; src/components/site/app/banner.tsx draws the bar everywhere else).
    ...appleBanner(found.v2?.app, url),
  };
}

/**
 * This page's JSON-LD (row 11.4): the academy (and, on a redesigned site, the WebSite with its
 * SearchAction, ACA-2482) on the home page, a breadcrumb trail on every
 * other page, and one SportsEvent per upcoming event the page lists. Public content only. `live`
 * (a revamped site's public live data, null on a classic site or an outage) adds the sports, the
 * ages and the pin where it carries them, and the page's programmes sections become Courses and
 * its trials sections dated Events (only while the site is open to search engines: the robots
 * switch).
 */
function ldNodes(r: Resolved, now: Date, live: SiteLiveData | null): object[] {
  const { found, page, locale, fallback } = r;
  // Ids and URLs on the primary host: one organization, not one per host (audit C1).
  const origin = siteOrigin(found.primaryHost);
  const abs = (path: string) => {
    const href = localizeHref(path, locale, fallback);
    return `${origin}${href === "/" ? "/" : href}`;
  };
  const events = upcomingSiteEvents(
    page.sections.flatMap((s) => (s.kind === "events" ? s.items : [])),
    now,
  );
  const trail = pageTrail({
    site: found.site,
    path: page.path,
    locale,
    abs,
    home: wordsFor(found.words, locale).labels.home,
  });
  // The live programmes and trials the page itself shows (the sections the document lists on it),
  // with the branches they run at; only for a site that is open (the same switch as robots).
  const open = !siteSeoFor(found.site, page, locale).noIndex && siteIndexable();
  const shown = (kind: "programmes" | "trials"): SiteLiveItem[] => {
    const ids = new Set(
      (found.v2?.pages.find((p) => p.path === page.path)?.sections ?? [])
        .filter((s) => s.kind === kind)
        .map((s) => s.id),
    );
    return (live?.sections ?? [])
      .filter((s) => s.kind === kind && ids.has(s.sectionId))
      .flatMap((s) => s.items);
  };
  const branches = (live?.sections ?? [])
    .filter((s) => s.kind === "branches")
    .flatMap((s) => s.items);
  const contact =
    found.site.pages.flatMap((p) => p.sections).find((s) => s.kind === "contact") ?? null;
  const provider = { name: found.academy.name, origin, url: abs("/") };
  // The site's search (ACA-2482): a redesigned site's generated page at /search, unless the academy
  // wrote a page of its own there (which would not read `?q=`). A classic site has no search page.
  const searchable = !!found.v2 && !found.v2.pages.some((p) => p.path === SEARCH_PATH);
  return [
    ...(page.path === "/" && searchable
      ? websiteLd({
          name: found.academy.name,
          origin,
          url: abs("/"),
          searchUrl: abs(SEARCH_PATH),
          locale,
        })
      : []),
    ...(page.path === "/"
      ? academyLd({
          name: found.academy.name,
          logo: httpsUrl(found.academy.logoUrl),
          origin,
          url: abs("/"),
          site: found.site,
          locale,
          facts: academyFacts(live, isRegistrySport),
        })
      : []),
    ...(trail.length > 1 ? [breadcrumbLd(trail)] : []),
    ...eventsLd({
      events: eventsWithFacts(events, live),
      organizer: provider,
      pageUrl: abs(page.path),
      abs,
      locale,
      fallback,
    }),
    ...coursesLd({
      open,
      programmes: shown("programmes"),
      branches,
      contact,
      provider,
      locale,
      fallback,
    }),
    ...trialEventsLd({
      open,
      now,
      trials: shown("trials"),
      branches,
      contact,
      listed: events,
      organizer: provider,
      pageUrl: abs(page.path),
      abs,
      locale,
      fallback,
    }),
  ];
}

export default async function SitePageRoute({ params, searchParams }: PageProps) {
  // A language code in another case (`/zh-hans`, `/PT-BR`) is a permanent redirect to the exact
  // code (the Worker answers it first in production, src/functions/edge-request.function.ts `canonicalLocalePath`).
  const { locale: asked, path: rest } = await params;
  const exact = exactLocale(asked);
  if (exact) {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries((await searchParams) ?? {}))
      for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) query.append(k, one);
    const qs = query.toString();
    permanentRedirect(`/${exact}${rest?.length ? `/${rest.join("/")}` : ""}${qs ? `?${qs}` : ""}`);
  }
  // A site that is not live: its holding page on every path (the site's pages are not served).
  const held = await holding(params, searchParams);
  if (held) return <HoldingPage {...held} now={new Date()} />;
  // The not-found view itself, asked for by the Worker entry to fill a 404 answer.
  const view = await notFoundView(params, searchParams);
  // A page the site still explains, drawn into the Worker's 404 answer.
  if (view?.gone) return view.gone.body;
  // A redesigned academy's not-found view keeps its own frame (approved 2026-11-12).
  if (view?.found.v2)
    return (
      <AcademyNotFound
        found={{ ...view.found, v2: view.found.v2 }}
        locale={view.locale}
        now={new Date()}
      />
    );
  if (view) return <NotFoundView found={view.found} locale={view.locale} />;
  const r = await resolve(params);
  if (!r) {
    const g = await generated(params, searchParams);
    const body = g ? await generatedPage(g) : null;
    if (body) return body;
    // A page the site still explains (a programme taken off the website) is a 404 as well: the
    // Worker fills the answer from the not-found view, which draws its body for `?from=<path>`
    // (custom-worker.mjs; Next's own boundary, in `next dev`, shows the plain not-found view).
    notFound();
  }
  const { found, page, locale, fallback } = r;
  // The redesigned site (plan sites-builder §5.2): same host, language and page resolution and
  // the same organization / breadcrumb JSON-LD; the body is drawn by the v2 renderer.
  if (found.v2) {
    const at = new Date();
    const needsLive = found.v2.pages.some(
      (p) =>
        p.path === page.path &&
        p.sections.some((s) =>
          [
            "programmes",
            "schedule",
            "trials",
            "fees",
            "branches",
            "coaches",
            "results",
            // a trial or registration form placed as a section reads the groups it offers
            "form",
          ].includes(s.kind),
        ),
    );
    // The home page and a page with events also read the live data for the JSON-LD's facts
    // (one cached call per request, the same answer the sections use).
    const hasEvents = page.sections.some((s) => s.kind === "events");
    const live =
      needsLive || page.path === "/" || hasEvents ? await getLiveData(await requestHost()) : null;
    return (
      <AcademyPage
        fallback={fallback}
        found={found as PublicSite & { v2: NonNullable<PublicSite["v2"]> }}
        languages={pageLocales(page, fallback, found.v2.locales)}
        ld={ldNodes(r, at, live)}
        live={needsLive ? live : null}
        locale={locale}
        logo={httpsUrl(found.academy.logoUrl)}
        now={at}
        path={page.path}
        query={siteQuery(await searchParams)}
      />
    );
  }
  const labels = classicLabels(wordsFor(found.words, locale).labels, locale);
  const now = new Date();
  const ctx = { locale, fallback, labels, now };
  const logo = httpsUrl(found.academy.logoUrl);
  const { header, footer } = found.site.menus;
  const languages = pageLocales(page, fallback);
  const first = page.sections[0];
  const firstHeading = !!first && "title" in first && !!siteText(first.title, locale, fallback);
  const ld = ldNodes(r, now, null);

  return (
    <>
      <a className="skip" href="#content">
        {labels.skip}
      </a>
      <header className="frame header">
        <a className="brand" href={localizeHref("/", locale, fallback)}>
          {logo ? <img alt="" height={32} src={logo} width={32} /> : null}
          <span>{found.academy.name}</span>
        </a>
        {header.length ? (
          <nav aria-label={labels.headerNav}>
            <ul>
              {header.map((l, i) => (
                <li key={i}>
                  <SiteAnchor ctx={ctx} link={l} />
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </header>

      <main className="frame" id="content">
        {/* A string child: React writes it verbatim (only `</script` is neutralised), no HTML. */}
        {ld.length ? <script type="application/ld+json">{ldJson(ld)}</script> : null}
        {/* A page whose first section has no heading still gets an h1, for screen readers. */}
        {firstHeading ? null : (
          <h1 className="visually-hidden">{siteText(page.title, locale, fallback)}</h1>
        )}
        {page.sections.map((s, i) => (
          <Section ctx={ctx} first={i === 0} key={i} section={s} />
        ))}
      </main>

      <footer className="frame footer">
        {footer.length ? (
          <nav aria-label={labels.footerNav}>
            <ul>
              {footer.map((l, i) => (
                <li key={i}>
                  <SiteAnchor ctx={ctx} link={l} />
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {languages.length > 1 ? (
          <nav aria-label={labels.languages}>
            <ul>
              {languages.map((l) => (
                <li key={l}>
                  <a
                    aria-current={l === locale ? "true" : undefined}
                    href={localizeHref(page.path, l, fallback)}
                    hrefLang={l}
                    lang={l}
                  >
                    {LANGUAGE_NAMES[l]}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <p className="muted">{labels.poweredBy}</p>
      </footer>
    </>
  );
}
