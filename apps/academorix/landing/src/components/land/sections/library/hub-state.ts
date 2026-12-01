/**
 * How a `/resources/<hub>` address is served (PAGE-TYPES section 6, "no thin pages"; rules in
 * `src/constants/marketing/content/collections.constant.ts`), without the page renderer: the hub route
 * (`./hub-route.ts`) redirects by it and the hub's share image
 * (`src/app/[locale]/resources/[slug]/opengraph-image.tsx`) keeps only the hubs that are pages. The share
 * image imports this file only, never the page renderer (a Worker size rule: an Open Graph route
 * that pulls in `DocPage` gets its own copy of the content snapshot, ACA-2031).
 */
import {
  DEFAULT_LOCALE,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import {
  collectionOfHub,
  helpCentreLanguage,
  hubHref,
  hubMode,
  type HubMode,
} from "@/src/constants/marketing/content/collections.constant";

import { loadCollection } from "./collection";

/**
 * The Help Centre in the visitor's language (it serves `/en`, `/ar` and `/ru`); English for the
 * other languages, as the `/resources/help` redirect in next.config.mjs does.
 */
export function helpCentreHref(locale: Locale): string {
  return `${hubHref("help", 0)}/${helpCentreLanguage(locale)}`;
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
