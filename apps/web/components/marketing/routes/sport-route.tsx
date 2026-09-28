import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { getAll, getPage } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

import { LocalizedDocPage } from "../page-route";

type Params = { params: Promise<{ slug: string }> };

/**
 * Route exports for `/sports/[slug]` in a locale. The sport's tint (a brand programme colour)
 * is scoped to the page as `--sport-tint`.
 */
export function sportRoute(locale: Locale = DEFAULT_LOCALE) {
  return {
    async generateStaticParams() {
      return (await getAll("sport", locale)).map((d) => ({ slug: d.slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const doc = await getPage("sport", (await params).slug, locale);
      return doc ? docMetadata(doc, { locale }) : {};
    },
    async Page({ params }: Params) {
      const doc = await getPage("sport", (await params).slug, locale);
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
