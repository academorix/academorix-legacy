// Academorix file contract:
// Purpose: page, part of this unit.
// Boundary: what page declares and nothing the rest of this unit owns.
// Runtime: isomorphic
// Governing contract: docs/plans/member-standard-2026-11.md

import { DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SearchPage } from "@/src/modules/search/components/search-page";
import { COPY } from "@/src/modules/site/functions/copy.function";
import { isLang, LANGS } from "@/src/modules/site/functions/i18n.function";
import { pageMetadata } from "@/src/modules/site/functions/seo.function";

type Props = { params: Promise<{ lang: string }> };

export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  // A search page is a tool, not content: never indexed.
  return {
    ...pageMetadata({ lang, path: "/search", title: COPY[lang].searchTitle, translatedIn: LANGS }),
    robots: { index: false, follow: true },
  };
}

export default async function Search({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const copy = COPY[lang];
  return (
    <DocsPage tableOfContent={{ enabled: false }}>
      <DocsTitle>{copy.searchTitle}</DocsTitle>
      <SearchPage copy={copy} lang={lang} />
    </DocsPage>
  );
}
