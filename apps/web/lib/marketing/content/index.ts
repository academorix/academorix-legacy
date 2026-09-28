/**
 * The one content loader. Pages call `getPage` / `getAll` / `getNavigation` /
 * `getSiteSettings` and nothing else.
 *
 * Content comes from Sanity (project 8h1qe8ww, dataset production) via GROQ in
 * `lib/sanity/queries.ts`. The local TS content (`./local.ts`) is the fallback:
 *
 * - Sanity unreachable, disabled (`SANITY_DISABLED=1`) or erroring → local content;
 * - the dataset has **no** documents of the requested type yet → local content;
 * - the dataset has documents of the type but not this slug → `null` (a real 404).
 *
 * Every read is tagged (`sanity`, `sanity:<type>`, `sanity:<type>:<slug>`) so the GROQ webhook
 * at `/api/revalidate` refreshes exactly what changed.
 */
import { sanityFetch } from "@/lib/sanity/fetch";
import { toDoc, toNavigation } from "@/lib/sanity/normalize";
import {
  DOC_BY_SLUG_QUERY,
  DOCS_BY_TYPE_QUERY,
  NAVIGATION_QUERY,
  SITE_SETTINGS_QUERY,
} from "@/lib/sanity/queries";
import type {
  DOC_BY_SLUG_QUERYResult,
  DOCS_BY_TYPE_QUERYResult,
  NAVIGATION_QUERYResult,
  SITE_SETTINGS_QUERYResult,
} from "@/lib/sanity/sanity.types";

import { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } from "./local";
import type { AnyDoc, DocType, DocTypeMap, NavigationDoc, SanityImageRef, SiteSettingsDoc } from "./schema";

/** The site renders English today; Arabic documents are authored in the Studio ahead of `/ar`. */
const LANGUAGE = "en";

export async function getAll<T extends DocType>(type: T): Promise<DocTypeMap[T][]> {
  const res = await sanityFetch<DOCS_BY_TYPE_QUERYResult>({
    query: DOCS_BY_TYPE_QUERY,
    params: { type, language: LANGUAGE },
    tags: [`sanity:${type}`],
  });
  if (res && res.count > 0) return res.docs.map((d) => toDoc(d) as DocTypeMap[T]);
  return [...(LOCAL_DOCS[type] as readonly DocTypeMap[T][])];
}

export async function getPage<T extends DocType>(type: T, slug: string): Promise<DocTypeMap[T] | null> {
  const res = await sanityFetch<DOC_BY_SLUG_QUERYResult>({
    query: DOC_BY_SLUG_QUERY,
    params: { type, slug, language: LANGUAGE },
    tags: [`sanity:${type}`, `sanity:${type}:${slug}`],
  });
  if (res && res.count > 0) return res.doc ? (toDoc(res.doc) as DocTypeMap[T]) : null;
  return (LOCAL_DOCS[type] as readonly DocTypeMap[T][]).find((d) => d.slug === slug) ?? null;
}

export async function getNavigation(): Promise<NavigationDoc> {
  const res = await sanityFetch<NAVIGATION_QUERYResult>({
    query: NAVIGATION_QUERY,
    params: { language: LANGUAGE },
    tags: ["sanity:navigation"],
  });
  return res ? toNavigation(res) : LOCAL_NAVIGATION;
}

export async function getSiteSettings(): Promise<SiteSettingsDoc> {
  const res = await sanityFetch<SITE_SETTINGS_QUERYResult>({
    query: SITE_SETTINGS_QUERY,
    params: { language: LANGUAGE },
    tags: ["sanity:siteSettings"],
  });
  if (!res) return LOCAL_SITE_SETTINGS;
  return {
    ...LOCAL_SITE_SETTINGS,
    siteName: res.siteName,
    description: res.description,
    ogImage: (res.ogImage ?? undefined) as SanityImageRef | undefined,
  };
}

/** Public path of a document. */
export function pathOf(doc: AnyDoc): string {
  switch (doc._type) {
    case "page":
      return doc.path;
    case "sport":
      return `/sports/${doc.slug}`;
    case "solution":
      return `/solutions/${doc.slug}`;
    case "resource":
      return `/resources/${doc.slug}`;
    case "legal":
      return `/legal/${doc.slug}`;
  }
}

export type * from "./schema";
