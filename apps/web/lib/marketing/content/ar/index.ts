/**
 * Arabic drafts of every English document — part of the build-time fallback snapshot.
 *
 * Sanity holds the Arabic documents (`<type>-<slug>-ar`, `navigation-ar`, `siteSettings-ar`),
 * imported from `apps/studio/seed/landing-ar-full.ndjson`, which the seed builds from these
 * dictionaries. The loader applies the same dictionaries to the English snapshot only when the
 * dataset has no Arabic document for a page, so `/ar` reads the same before and after the import.
 *
 * Voice: Modern Standard Arabic for a Gulf audience, confident and warm, sentence case; not
 * word-for-word. Product names (Academorix, Footbar), numbers (Western digits), prices, currency
 * codes, URLs and slugs stay as they are. Owner decision (2026-09-29): accepted without a native
 * review; only legal documents carry a "Pending legal review — English prevails" notice.
 */
import type { AnyDoc, NavigationDoc, SiteSettingsDoc } from "../schema";

import * as ai from "./ai";
import * as landing from "./landing";
import * as legal from "./legal";
import * as navigation from "./navigation";
import * as pages from "./pages";
import * as pricing from "./pricing";
import * as product from "./product";
import * as resources from "./resources";
import * as safety from "./safety";
import * as site from "./site";
import * as solutions from "./solutions";
import * as sports from "./sports";
import { translate, type Dictionary, type TranslateResult } from "./translate";

const PARTS = [
  site,
  navigation,
  pages,
  product,
  safety,
  ai,
  pricing,
  sports,
  solutions,
  resources,
  legal,
  landing,
];

/** The merged Arabic dictionary. A later part never silently overrides an earlier one (the seed checks). */
export const AR: Dictionary = {
  strings: Object.assign({}, ...PARTS.map((p) => p.STRINGS)) as Record<string, string>,
  marks: Object.assign({}, ...PARTS.map((p) => p.MARKS)) as Record<string, string>,
};

/** Same English text translated differently by two dictionary parts (the seed fails on these). */
export function conflictingEntries(): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const p of PARTS) {
    for (const [en, ar] of Object.entries(p.STRINGS)) {
      const prev = seen.get(en);
      if (prev !== undefined && prev !== ar) out.push(en);
      seen.set(en, ar);
    }
  }
  return out;
}

/**
 * The Arabic draft of an English document. Legal documents stay marked `translationPending`
 * (English prevails) and out of the index; any other document is pending only when a string
 * had no translation (the English document changed after the dictionary was written).
 */
export function arabicDoc<D extends AnyDoc>(en: D): TranslateResult<D> {
  const { value, missing } = translate(en, AR);
  const isLegal = en._type === "legal";
  const doc: D = {
    ...value,
    translationPending: isLegal || missing.length > 0,
    seo: isLegal ? { ...value.seo, noIndex: true } : value.seo,
  };
  return { value: doc, missing };
}

export function arabicNavigation(en: NavigationDoc): TranslateResult<NavigationDoc> {
  return translate(en, AR);
}

export function arabicSiteSettings(en: SiteSettingsDoc): TranslateResult<SiteSettingsDoc> {
  return translate(en, AR);
}
