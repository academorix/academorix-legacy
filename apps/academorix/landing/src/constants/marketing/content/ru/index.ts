/**
 * Russian drafts of every English document — part of the build-time fallback snapshot, built
 * the same way as the Arabic ones (`../ar/index.ts`, `../translate.constant.ts`): each part maps the
 * exact English text to its Russian, so `/ru` renders the English snapshot translated whenever
 * the dataset has no Russian document for a page.
 *
 * Voice: professional, warm Russian for sports-academy owners, addressing the reader as «вы»,
 * sentence case; not word-for-word. Brand, product and plan names (Academorix, Footbar, Starter,
 * Pro, Business, Enterprise), numbers, prices, currency codes, URLs and slugs stay as they are.
 * A legal document whose translation is not final carries the "Translation pending" notice, as on `/ar`.
 */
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
import { conflicts, mergeParts, type Dictionary } from "../translate.constant";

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

/** The merged Russian dictionary. */
export const RU: Dictionary = mergeParts(PARTS);

/** Same English text translated differently by two dictionary parts (the parity test fails on these). */
export function conflictingEntries(): string[] {
  return conflicts(PARTS);
}
