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
 * while those collections are empty. The changelog is not offered (its entries have no page), and
 * neither should a withdrawn collection or the help articles be (`collections.ts`).
 */
export interface LibraryLatestSection extends SectionBase {
  _type: "libraryLatest";
  collections: Exclude<LibraryCollection, "changelog">[];
  /** How many cards, 3 by default (one row on a wide screen). */
  limit?: number;
  /** A quiet link under the cards (e.g. "What shipped lately" → the changelog). */
  link?: LinkRef;
}

/** The library types that can have an index page of their own (PAGE-TYPES section 6). */
export type ShelfCollection = "blog" | "guides" | "templates" | "changelog";

/**
 * `libraryShelf` — one type of the library on the `/resources` hub. Below the threshold
 * (`OWN_INDEX_MIN_ITEMS` in `collections.ts`) it lists every item and the type's index address
 * redirects to it (`/resources#<hub>`; the section's anchor defaults to the hub's slug); from the
 * threshold on, it shows the newest `limit` items and `allLabel` links to the type's own index.
 * Draws nothing while the type is empty.
 */
export interface LibraryShelfSection extends SectionBase {
  _type: "libraryShelf";
  collection: ShelfCollection;
  /** With an index page of its own: how many of the newest items show (3 by default). */
  limit?: number;
  /** The quiet link to the type's own index page, shown only when it has one. */
  allLabel?: string;
}

export type LandLibrarySection = LibraryLatestSection | LibraryShelfSection;
