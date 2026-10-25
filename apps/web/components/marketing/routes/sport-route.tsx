import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";

import { isLocale, type Locale } from "@/lib/i18n/locale";
import { getAll, getPage } from "@/lib/marketing/content";
import { docMetadata, notFoundMetadata } from "@/lib/marketing/seo";

import { LocalizedDocPage } from "../page-route";

type Params = { params: Promise<{ locale: string; slug: string }> };

/**
 * Route exports for `/sports/[slug]`. Reads locale from route params.
 * The sport's tint (a brand programme colour) is scoped to the page as `--sport-tint`.
 */
export function sportRoute() {
  return {
    async generateStaticParams({ params }: { params: { locale: string; slug: string } }) {
      const { locale } = params;
      if (!isLocale(locale)) return [];
      return (await getAll("sport", locale)).map((d) => ({ slug: d.slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("sport", slug, locale);
      return doc ? docMetadata(doc, { locale }) : notFoundMetadata(locale);
    },
    async Page({ params }: Params) {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("sport", slug, locale);
      if (!doc) notFound();
      const style = { "--sport-tint": `var(--programme-${doc.theme.tint})` } as CSSProperties;
      return (
        <div data-sport={doc.slug} style={style}>
          <LocalizedDocPage doc={doc} locale={locale} />
        </div>
      );
    },
  };
}
