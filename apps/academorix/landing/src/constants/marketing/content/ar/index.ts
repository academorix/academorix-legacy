/**
 * Arabic drafts of every English document — part of the build-time fallback snapshot.
 *
 * Sanity holds the Arabic documents (`<type>-<slug>-ar`, `navigation-ar`, `siteSettings-ar`),
 * imported from `apps/academorix/cms/seed/landing-ar-full.ndjson`, which the seed builds from these
 * dictionaries. The loader applies the same dictionaries to the English snapshot only when the
 * dataset has no Arabic document for a page, so `/ar` reads the same before and after the import.
 *
 * Voice: Modern Standard Arabic for a Gulf audience, confident and warm, sentence case; not
 * word-for-word. The brand is written أكاديموريكس in running Arabic text, as the logo writes it, with
 * "Academorix AI" as أكاديموريكس AI (owner, 2 Dec 2026, FIG-88, ACA-2947) and "Academorix Assistant" as
 * مساعد أكاديموريكس (ACA-2822). In running Arabic text the brand alone is أكاديموريكس, and a product
 * name is the Arabic brand, then the product's own word in Latin: أكاديموريكس Pay, أكاديموريكس Oversight,
 * أكاديموريكس Ops, أكاديموريكس AI (CTO, 2 Dec 2026, FIG-88; the Help Centre's form). The lock-ups ("X by
 * Academorix"), store names and the "Powered by" badge «بدعم من Academorix» stay Latin (glossary row 1);
 * other names (Footbar), plan names (Starter, Pro, Business, Enterprise: SKUs on invoices and receipts, Latin
 * script inside Arabic text, ACA-3138), header names, numbers (Western digits), prices, currency codes, URLs
 * and slugs stay as they are. Owner decision (2026-09-29): accepted without a native
 * review; a legal document whose translation is not final carries the "Translation pending" notice.
 */
import type { AnyDoc, NavigationDoc, SiteSettingsDoc } from "../schema";

import * as ai from "./ai.constant";
import { LAND_PARTS } from "./land";
import * as landing from "./landing.constant";
import * as legal from "./legal.constant";
import * as navigation from "./navigation.constant";
import * as pages from "./pages.constant";
import * as pricing from "./pricing.constant";
import * as product from "./product.constant";
import * as resources from "./resources.constant";
import * as safety from "./safety.constant";
import * as site from "./site.constant";
import * as solutions from "./solutions.constant";
import * as sports from "./sports.constant";
import {
  conflicts,
  draftDoc,
  mergeParts,
  translate,
  type Dictionary,
  type TranslateResult,
} from "../translate.constant";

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
