import type { PublicSiteDocument, SiteLocale } from "@academorix/domain";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { getLiveData } from "@/src/functions/live.function";

import type { SiteQuery } from "../ctx";
import type { PublicSite } from "@/src/functions/site.function";

import { appPage } from "./app";
import { branchPage } from "./branch";
import { newsPage } from "./news";
import { orgPage } from "./org";
import { policyPage } from "./policy";
import { programmePage } from "./programme";
import { registerPage } from "./register";
import { searchPage } from "./search";
import { trialPage } from "./trial";
import type { GeneratedInput, GeneratedPage } from "./types";

/*
 * The generated pages, in the order they are tried. The route (`app/[locale]/[[...path]]`) asks
 * here only when the published document has no page at the visited path, and only for a revamped
 * (schema 2) site: a page the academy wrote always wins, a classic site has none.
 */
export const GENERATED: readonly GeneratedPage[] = [
  trialPage,
  registerPage,
  appPage,
  branchPage,
  programmePage,
  newsPage,
  orgPage,
  policyPage,
  searchPage,
];

async function inputFor(o: {
  found: PublicSite;
  path: string;
  locale: SiteLocale;
  host: string | null;
  now: Date;
  query?: SiteQuery;
}): Promise<{ page: GeneratedPage; input: GeneratedInput } | null> {
  const doc = o.found.v2;
  if (!doc) return null;
  const page = GENERATED.find((g) => g.matches(o.path, doc));
  if (!page) return null;
  const found = o.found as PublicSite & { v2: PublicSiteDocument };
  return {
    page,
    input: {
      found,
      path: o.path,
      locale: o.locale,
      fallback: doc.defaultLocale,
      live: page.needsLive ? await getLiveData(o.host) : null,
      now: o.now,
      query: o.query,
      host: o.host,
    },
  };
}

/** The generated page at this path, or null (the route answers 404). */
export async function generatedPage(o: {
  found: PublicSite;
  path: string;
  locale: SiteLocale;
  host: string | null;
  now: Date;
  /** The visited address's query (the page's filters). */
  query?: SiteQuery;
}): Promise<ReactNode | null> {
  const hit = await inputFor(o);
  return hit ? hit.page.render(hit.input) : null;
}

/** Its metadata, or null. */
export async function generatedMetadata(o: {
  found: PublicSite;
  path: string;
  locale: SiteLocale;
  host: string | null;
  now: Date;
}): Promise<Metadata | null> {
  const hit = await inputFor(o);
  return hit ? hit.page.metadata(hit.input) : null;
}

/**
 * The body and metadata of a page the site no longer has but still explains (a programme taken
 * off the website), or null. The route answers it with a 404.
 */
export async function generatedGone(o: {
  found: PublicSite;
  path: string;
  locale: SiteLocale;
  host: string | null;
  now: Date;
  query?: SiteQuery;
}): Promise<{ body: ReactNode; metadata: Metadata } | null> {
  const hit = await inputFor(o);
  return hit?.page.gone?.(hit.input) ?? null;
}
