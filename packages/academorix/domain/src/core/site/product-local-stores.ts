/*
 * What a product app keeps in this browser, by NAME only (ACA-2653 R1). Two apps now touch the same data:
 * the console and the Venue app both read and write the Venue editor's tracing underlay and mirrored drafts,
 * and the session code of either app must be able to remove them on sign-out without importing the other's
 * code. The names are persisted on people's devices: renaming one orphans what is stored there.
 *
 * Nothing here reads or writes storage; the product's own code does, and the housekeeping of a session end
 * deletes by these names.
 */

export interface ProductLocalStores {
  /** The IndexedDB database and its object store (for example the tracing picture). */
  readonly indexedDb: { readonly name: string; readonly store: string };
  /** Every localStorage key of the product starts with this prefix, then a dot. */
  readonly localStoragePrefix: string;
}

/** The Venue editor: a tracing underlay (never uploaded) and the unsaved drafts it mirrors. */
const VENUE_LOCAL_STORES: ProductLocalStores = {
  indexedDb: { name: "academorix-venue-editor", store: "underlays" },
  localStoragePrefix: "academorix.venue-draft",
};

export const PRODUCT_LOCAL_STORES: { readonly venue: ProductLocalStores } = {
  venue: VENUE_LOCAL_STORES,
};
