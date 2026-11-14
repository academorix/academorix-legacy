import type { PublicSiteDocument, SiteLocale } from "@academorix/domain";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { getLiveData } from "@/lib/live";
import type { PublicSite } from "@/lib/site";

import { appPage } from "./app";
import { branchPage } from "./branch";
import { programmePage } from "./programme";
import { registerPage } from "./register";
import { trialPage } from "./trial";
import type { GeneratedInput, GeneratedPage } from "./types";

/*
 * The generated pages, in the order they are tried. The route (`app/[locale]/[[...path]]`) asks
 * here only when the published document has no page at the visited path, and only for a revamped
 * (schema 2) site: a page the academy wrote always wins, a classic site has none.
 */
export const GENERATED: readonly GeneratedPage[] = [trialPage, registerPage, appPage, branchPage, programmePage];

async function inputFor(o: {
  found: PublicSite;
  path: string;
  locale: SiteLocale;
  host: string | null;
  now: Date;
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
