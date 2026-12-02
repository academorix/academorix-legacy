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

/*
 * Whose a stored key is, by name only (ACA-2653 R2): both apps read these rules, so a sign-in in either one removes
 * what another person left on this device and keeps the same person's data for any academy (two tabs on two
 * academies are allowed). The storage calls themselves are each app's.
 */

/**
 * The person a localStorage key of a product names (`<prefix>.<academy>.<person>.<record>`), or null for a key of
 * another product, an older one with no person, or a damaged one.
 */
export function localKeyPerson(stores: ProductLocalStores, key: string): string | null {
  const prefix = `${stores.localStoragePrefix}.`;
  if (!key.startsWith(prefix)) return null;
  const parts = key.slice(prefix.length).split(".");
  return parts.length === 3 && parts[1] ? parts[1] : null;
}

/** The person an IndexedDB key of a product names (`<academy>:<person>:<record>`), or null. */
export function indexedKeyPerson(key: string): string | null {
  const parts = key.split(":");
  return parts.length === 3 && parts[1] ? parts[1] : null;
}

/** Of `keys`, those that belong to somebody else than `userId`: another person's, or no person's. No `userId` takes all. */
export function keysOfOthers(
  keys: readonly string[],
  userId: string | null | undefined,
  personOf: (key: string) => string | null,
): string[] {
  return keys.filter((k) => !userId || personOf(k) !== userId);
}
