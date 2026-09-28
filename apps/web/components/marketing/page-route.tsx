import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getAll, getPage, type DocType } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

import { DocPage } from "./doc-page";

/** Route exports for a single `page` document served at a fixed path. */
export function pageRoute(slug: string) {
  return {
    async generateMetadata(): Promise<Metadata> {
      const doc = await getPage("page", slug);
      return doc ? docMetadata(doc) : {};
    },
    async Page() {
      const doc = await getPage("page", slug);
      if (!doc) notFound();
      return <DocPage doc={doc} />;
    },
  };
}

/** Route exports for `/<base>/[slug]` over every document of a type. */
export function collectionRoute(type: Exclude<DocType, "page">) {
  type Params = { params: Promise<{ slug: string }> };
  return {
    async generateStaticParams() {
      return (await getAll(type)).map((d) => ({ slug: d.slug }));
    },
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const doc = await getPage(type, (await params).slug);
      return doc ? docMetadata(doc) : {};
    },
    async Page({ params }: Params) {
      const doc = await getPage(type, (await params).slug);
      if (!doc) notFound();
      return <DocPage doc={doc} />;
    },
  };
}
