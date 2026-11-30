import type { Metadata } from "next";

import { breadcrumbLd } from "@/src/functions/ld.function";
import {
  ogLocale,
  pageUrl,
  shareCardUrl,
  shareImage,
  siteOrigin,
} from "@/src/functions/seo.function";
import { siteIndexable } from "@/src/functions/site.function";
import { httpsUrl } from "@/src/functions/site-url.function";
import { tx } from "@/src/functions/v2-view.function";

import type { GeneratedInput } from "../generated/types";
import { bookingLocales } from "./model";

/*
 * Search and share tags of a booking hand-off page, by the same rules as a page the academy wrote
 * (src/app/[locale]/[[...path]]/page.tsx): every URL on the primary host, hreflang for each language
 * the site publishes plus x-default, closed outside production and when the academy says so. A
 * page is indexable only with real content (dates or groups to show) and only at its base path: a
 * picked date or a place filter is a thin copy, canonical to the base and never indexed.
 */
export function bookingMetadata(
  input: GeneratedInput,
  o: { base: string; title: string; description: string; real: boolean; atBase: boolean },
): Metadata {
  const doc = input.found.v2;
  const { locale, fallback } = input;
  const origin = siteOrigin(input.found.primaryHost);
  const languages = bookingLocales(doc);
  const canonical = pageUrl(
    origin,
    o.base,
    languages.includes(locale) ? locale : fallback,
    fallback,
  );
  const site = tx(doc.seo.title, locale, fallback) || input.found.academy.name;
  const title = `${o.title} · ${site}`;
  const image = shareImage({
    ogImageKey: doc.seo.ogImageKey,
    ogImage: httpsUrl(doc.seo.ogImage),
    generated: shareCardUrl({
      origin,
      path: o.base,
      locale,
      publishedAt: input.found.publishedAt,
    }),
    origin,
  });
  const open =
    o.real && o.atBase && languages.includes(locale) && !doc.seo.noIndex && siteIndexable();
  return {
    metadataBase: new URL(origin),
    title,
    description: o.description,
    robots: open ? undefined : { index: false, follow: false },
    alternates: {
      canonical,
      languages: {
        ...Object.fromEntries(languages.map((l) => [l, pageUrl(origin, o.base, l, fallback)])),
        "x-default": pageUrl(origin, o.base, fallback, fallback),
      },
    },
    openGraph: {
      type: "website",
      title,
      description: o.description,
      siteName: input.found.academy.name,
      locale: ogLocale(locale, input.found.academy.country),
      alternateLocale: languages
        .filter((l) => l !== locale)
        .map((l) => ogLocale(l, input.found.academy.country)),
      url: canonical,
      images: [{ url: image.url, width: image.width, height: image.height }],
    },
    twitter: { card: image.card, title, description: o.description, images: [image.url] },
  };
}

/** The page's breadcrumb JSON-LD (home, then the page), on the primary host. */
export function bookingTrail(input: GeneratedInput, base: string, name: string, home: string) {
  const doc = input.found.v2;
  const { locale, fallback } = input;
  const origin = siteOrigin(input.found.primaryHost);
  const homePage = doc.pages.find((p) => p.path === "/");
  const homeUrl = pageUrl(origin, "/", locale, fallback);
  return breadcrumbLd([
    {
      name: tx(homePage?.title, locale, fallback) || home,
      url: homeUrl === origin ? `${origin}/` : homeUrl,
    },
    { name, url: pageUrl(origin, base, locale, fallback) },
  ]);
}
