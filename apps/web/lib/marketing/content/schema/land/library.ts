/**
 * New section types of the "library" area of the 2026-11 redesign (`/resources`, the resource
 * hubs, `/legal`). Each is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/library.ts` and drawn by
 * `apps/web/components/land/sections/library/`.
 *
 * The hubs keep the earlier `libraryList` type (`../library.ts`); its presentation is this area's.
 */
import type { LinkRef, SectionBase } from "../core";
import type { LibraryCollection } from "../library";

/**
 * `libraryLatest` — the newest documents across some collections of the resource library (the
 * Resources page's "new in the library" row): one link card each, newest first. Draws nothing
 * while those collections are empty. The changelog is not offered (its entries have no page).
 */
export interface LibraryLatestSection extends SectionBase {
  _type: "libraryLatest";
  collections: Exclude<LibraryCollection, "changelog">[];
  /** How many cards, 3 by default (one row on a wide screen). */
  limit?: number;
  /** A quiet link under the cards (e.g. "What shipped lately" → the changelog). */
  link?: LinkRef;
}

export type LandLibrarySection = LibraryLatestSection;
