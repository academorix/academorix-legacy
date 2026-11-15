/**
 * `/resources/<hub>`: which hub addresses serve a page and which redirect (PAGE-TYPES section 6,
 * "no thin pages"; rules in `lib/marketing/content/collections.ts`). The route file is a few lines
 * over this.
 *
 * - a type with its own index (six or more published items) keeps its page, as before;
 * - a type below that is prerendered as a permanent redirect to its shelf on the hub
 *   (`/resources#<hub>`), so the address keeps working when the count changes;
 * - a withdrawn collection (case studies, webinars) and the help articles are not served here at
 *   all: next.config.mjs redirects their addresses before routing (to `/resources` and to the Help
 *   Centre); the page below redirects the same way should a request still reach it.
 *
 * Metadata, the "translation pending" notice and the breadcrumb JSON-LD of a page that is served
 * come from the shared `collectionRoute`, unchanged.
 */
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";

import { collectionRoute } from "../../page-route";
import { DEFAULT_LOCALE, isLocale, localePath, type Locale } from "@/lib/i18n/locale";
import {
  collectionOfHub,
  hubHref,
  hubMode,
  type HubMode,
} from "@/lib/marketing/content/collections";

import { loadCollection } from "./list";

type Params = { params: Promise<{ locale: string; slug: string }> };

/** The Help Centre in the visitor's language (it serves `/en`, `/ar` and `/ru`). */
export function helpCentreHref(locale: Locale): string {
  return `${hubHref("help", 0)}/${locale}`;
}

/** How the hub `slug` is served in `locale`, with its item count; `null` for a hub that is not a library type. */
export async function hubState(
  slug: string,
  locale: Locale,
): Promise<{ mode: HubMode; target: string } | null> {
  const collection = collectionOfHub(slug);
  if (!collection) return null;
  const count = (await loadCollection(collection, locale)).length;
  const mode = hubMode(collection, count);
  const target =
    mode === "helpCentre" ? helpCentreHref(locale) : localePath(hubHref(collection, count), locale);
  return { mode, target };
}

export function libraryHubRoute() {
  const base = collectionRoute("resource");
  return {
    /**
     * Every hub that is a page or a redirect to its shelf (both prerendered: the layout allows no
     * other address). Withdrawn and Help Centre hubs are left out: next.config.mjs answers them.
     */
    async generateStaticParams(args: { params: { locale: string; slug: string } }) {
      const locale = isLocale(args.params?.locale) ? args.params.locale : DEFAULT_LOCALE;
      const all = await base.generateStaticParams(args);
      const out: { slug: string }[] = [];
      for (const p of all) {
        const state = await hubState(p.slug, locale);
        if (!state || state.mode === "index" || state.mode === "shelf") out.push(p);
      }
      return out;
    },

    async generateMetadata(props: Params): Promise<Metadata> {
      const { locale, slug } = await props.params;
      if (isLocale(locale)) {
        const state = await hubState(slug, locale);
        if (state && state.mode !== "index") return {};
      }
      return base.generateMetadata(props);
    },

    async Page(props: Params) {
      const { locale, slug } = await props.params;
      if (isLocale(locale)) {
        const state = await hubState(slug, locale);
        if (state && state.mode !== "index") permanentRedirect(state.target);
      }
      return base.Page(props);
    },
  };
}

/** The hubs whose share image is drawn: only those that are pages. */
export async function servedHubParams<P extends { locale: string; slug: string }>(
  params: readonly P[],
): Promise<P[]> {
  const out: P[] = [];
  for (const p of params) {
    const locale = isLocale(p.locale) ? p.locale : DEFAULT_LOCALE;
    const state = await hubState(p.slug, locale);
    if (!state || state.mode === "index") out.push(p);
  }
  return out;
}
