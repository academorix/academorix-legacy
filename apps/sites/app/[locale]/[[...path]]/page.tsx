import {
  SITE_LOCALES,
  sitePage,
  siteSeoFor,
  siteText,
  upcomingSiteEvents,
  type SiteLocale,
  type SitePage,
} from "@academorix/domain";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Section, SiteAnchor } from "@/components/sections";
import { LABELS, LANGUAGE_NAMES } from "@/lib/labels";
import { academyLd, breadcrumbLd, eventsLd, ldJson, pageTrail } from "@/lib/ld";
import { currentSite, requestHost, type PublicSite } from "@/lib/site";
import { httpsUrl, localeFor, localizeHref, pathFrom } from "@/lib/site-url";

/*
 * Every page of every academy site (ADR-0021): host → published document → the page at this
 * path, in the visited language. Rendered per request (the host decides the academy).
 */

type Props = { params: Promise<{ locale: string; path?: string[] }> };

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
  return locale && page ? { found, page, locale, fallback } : null;
}

/** Languages this page has a title in (the default language always). */
const pageLocales = (page: SitePage, fallback: SiteLocale): SiteLocale[] =>
  SITE_LOCALES.filter((l) => l === fallback || !!page.title[l]?.trim());

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await resolve(params);
  if (!r) return { robots: { index: false, follow: false } };
  const { found, page, locale, fallback } = r;
  const seo = siteSeoFor(found.site, page, locale);
  const host = await requestHost();
  const og = httpsUrl(seo.ogImage);
  return {
    metadataBase: host ? new URL(`https://${host}`) : undefined,
    title: seo.title,
    description: seo.description || undefined,
    robots: seo.noIndex ? { index: false, follow: false } : undefined,
    alternates: {
      canonical: localizeHref(page.path, locale, fallback),
      languages: Object.fromEntries(
        pageLocales(page, fallback).map((l) => [l, localizeHref(page.path, l, fallback)]),
      ),
    },
    openGraph: {
      type: "website",
      title: seo.title,
      description: seo.description || undefined,
      siteName: found.academy.name,
      locale,
      url: localizeHref(page.path, locale, fallback),
      images: og ? [{ url: og, width: 1200, height: 630 }] : undefined,
    },
  };
}

/**
 * This page's JSON-LD (row 11.4): the academy on the home page, a breadcrumb trail on every
 * other page, and one SportsEvent per upcoming event the page lists. Public content only.
 */
function ldNodes(host: string | null, r: Resolved, now: Date): object[] {
  if (!host) return [];
  const { found, page, locale, fallback } = r;
  const origin = `https://${host}`;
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
    home: LABELS[locale].home,
  });
  return [
    ...(page.path === "/"
      ? academyLd({
          name: found.academy.name,
          logo: httpsUrl(found.academy.logoUrl),
          origin,
          url: abs("/"),
          site: found.site,
          locale,
        })
      : []),
    ...(trail.length > 1 ? [breadcrumbLd(trail)] : []),
    ...eventsLd({
      events,
      organizer: { name: found.academy.name, origin, url: abs("/") },
      pageUrl: abs(page.path),
      abs,
      locale,
      fallback,
    }),
  ];
}

export default async function SitePageRoute({ params }: Props) {
  const r = await resolve(params);
  if (!r) notFound();
  const { found, page, locale, fallback } = r;
  const labels = LABELS[locale];
  const now = new Date();
  const ctx = { locale, fallback, labels, now };
  const logo = httpsUrl(found.academy.logoUrl);
  const { header, footer } = found.site.menus;
  const languages = pageLocales(page, fallback);
  const first = page.sections[0];
  const firstHeading = !!first && "title" in first && !!siteText(first.title, locale, fallback);
  const ld = ldNodes(await requestHost(), r, now);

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
