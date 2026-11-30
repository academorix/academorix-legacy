/**
 * Arabic drafts of every English document — part of the build-time fallback snapshot.
 *
 * Sanity holds the Arabic documents (`<type>-<slug>-ar`, `navigation-ar`, `siteSettings-ar`),
 * imported from `apps/academorix/cms/seed/landing-ar-full.ndjson`, which the seed builds from these
 * dictionaries. The loader applies the same dictionaries to the English snapshot only when the
 * dataset has no Arabic document for a page, so `/ar` reads the same before and after the import.
 *
 * Voice: Modern Standard Arabic for a Gulf audience, confident and warm, sentence case; not
 * word-for-word. Product names (Academorix, Footbar), numbers (Western digits), prices, currency
 * codes, URLs and slugs stay as they are. Owner decision (2026-09-29): accepted without a native
 * review; a legal document whose translation is not final carries the "Translation pending" notice.
 */
import type { AnyDoc, NavigationDoc, SiteSettingsDoc } from "../schema";

import * as ai from "./ai";
import { LAND_PARTS } from "./land";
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
import {
  conflicts,
  draftDoc,
  mergeParts,
  translate,
  type Dictionary,
  type TranslateResult,
} from "../translate";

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
  ...LAND_PARTS,
];

/** The merged Arabic dictionary. A later part never silently overrides an earlier one (the seed checks). */
export const AR: Dictionary = mergeParts(PARTS);

/** Same English text translated differently by two dictionary parts (the seed fails on these). */
export function conflictingEntries(): string[] {
  return conflicts(PARTS);
}

/** The Arabic draft of an English document (see `draftDoc`). */
export function arabicDoc<D extends AnyDoc>(en: D): TranslateResult<D> {
  return draftDoc(en, AR, "ar");
}

export function arabicNavigation(en: NavigationDoc): TranslateResult<NavigationDoc> {
  return translate(en, AR);
}

export function arabicSiteSettings(en: SiteSettingsDoc): TranslateResult<SiteSettingsDoc> {
  return translate(en, AR);
}
