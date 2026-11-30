import { DocsPage, DocsTitle } from "fumadocs-ui/layouts/notebook/page";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SearchPage } from "@/components/search-page";
import { searchTags } from "@/lib/catalog";
import { COPY } from "@/lib/copy";
import { isLang, LANGS } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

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
      <SearchPage
        copy={{
          searchPlaceholder: copy.searchPlaceholder,
          searchEmpty: copy.searchEmpty,
        }}
        lang={lang}
        tags={searchTags(lang)}
      />
    </DocsPage>
  );
}
