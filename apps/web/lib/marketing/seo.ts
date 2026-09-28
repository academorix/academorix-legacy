import type { Metadata } from "next";
import { stegaClean } from "next-sanity";

import { urlFor } from "@/lib/sanity/image";

import type { AnyDoc, SanityImageRef } from "./content";
import { pathOf } from "./content";
import { SITE_NAME, SITE_URL, absoluteUrl } from "./site";

/** A Sanity share image as Open Graph image metadata (1200×630, hotspot-aware). */
export function shareImage(image: SanityImageRef | undefined) {
  if (!image?.asset?._ref) return undefined;
  return {
    url: urlFor(image).width(1200).height(630).url(),
    width: 1200,
    height: 630,
    alt: stegaClean(image.alt),
  };
}

/**
 * Per-document metadata: title, description, canonical, Open Graph, robots. Values are
 * `stegaClean`ed so visual-editing markers never reach `<head>`.
 */
export function docMetadata(doc: AnyDoc, opts?: { absoluteTitle?: boolean }): Metadata {
  const path = pathOf(doc);
  const title = stegaClean(doc.seo.title);
  const description = stegaClean(doc.seo.description);
  const image = shareImage(doc.seo.ogImage);
  return {
    title: opts?.absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: absoluteUrl(path) },
    openGraph: {
      title,
      description,
      url: absoluteUrl(path),
      siteName: SITE_NAME,
      type: "website",
      ...(image ? { images: [image] } : {}),
    },
    twitter: { card: "summary_large_image", title, description, ...(image ? { images: [image.url] } : {}) },
    robots: doc.seo.noIndex ? { index: false, follow: true } : undefined,
  };
}

export const ORGANIZATION_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE_NAME,
  url: SITE_URL,
  logo: absoluteUrl("/brand/wordmark.light.svg"),
  description: "The operating system for sports academies.",
};

export const SOFTWARE_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE_NAME,
  applicationCategory: "BusinessApplication",
  operatingSystem: "iOS, Android, Web",
  url: SITE_URL,
  description:
    "Schedules, squads, attendance, progress, safeguarding and payments for sports academies — one app for coaches, families and athletes and a console for owners.",
  offers: { "@type": "Offer", url: absoluteUrl("/pricing"), priceCurrency: "AED" },
};
