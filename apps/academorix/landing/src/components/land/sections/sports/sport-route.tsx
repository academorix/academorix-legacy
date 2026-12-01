import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";

import { isLocale } from "@/src/functions/i18n/locale.function";
import { getAll, getPage } from "@/src/constants/marketing/content";
import { docMetadata } from "@/src/functions/marketing/seo.function";

import { LocalizedDocPage } from "#components/land/page-route";

type Params = { params: Promise<{ locale: string; slug: string }> };

/**
 * Route exports for `/sports/[slug]` in the 2026-11 design: one page per `sport` document (a page
 * for every registry sport). The sport's programme colour is scoped to the page as
 * `--sport-tint` (stripes and tags only; the lime stays the action colour), with its soft tag
 * colours `--sport-tint-soft` and `--sport-tint-ink`.
 */
export function sportRoute() {
  return {
    async generateStaticParams({ params }: { params: { locale: string } }) {
      const { locale } = params;
      if (!isLocale(locale)) return [];
      return (await getAll("sport", locale)).map((d) => ({ slug: d.slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("sport", slug, locale);
      return doc ? docMetadata(doc, { locale }) : {};
    },
    async Page({ params }: Params) {
      const { locale, slug } = await params;
      if (!isLocale(locale)) notFound();
      const doc = await getPage("sport", slug, locale);
      if (!doc) notFound();
      const tint = doc.theme.tint;
      const style = {
        "--sport-tint": `var(--programme-${tint})`,
        "--sport-tint-soft": `var(--programme-${tint}-soft)`,
        "--sport-tint-ink": `var(--programme-${tint}-soft-foreground)`,
      } as CSSProperties;
      return (
        <div data-sport={doc.slug} style={style}>
          <LocalizedDocPage doc={doc} locale={locale} />
        </div>
      );
    },
  };
}
