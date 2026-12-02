import { describe, expect, it } from "vitest";

import { PRODUCT_LOCAL_STORES } from "../product-local-stores";

/*
 * These names are on people's devices. A change here is a data migration, so the test pins them: if it
 * fails, the change must say how the old database and keys are removed.
 */
describe("PRODUCT_LOCAL_STORES", () => {
  it("names the Venue editor's IndexedDB database, its store and its localStorage prefix", () => {
    expect(PRODUCT_LOCAL_STORES.venue.indexedDb).toEqual({
      name: "academorix-venue-editor",
      store: "underlays",
    });
    expect(PRODUCT_LOCAL_STORES.venue.localStoragePrefix).toBe("academorix.venue-draft");
  });

  it("keeps every product's prefix distinct from the others and free of a trailing dot", () => {
    const prefixes = Object.values(PRODUCT_LOCAL_STORES).map((p) => p.localStoragePrefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const p of prefixes) expect(p.endsWith(".")).toBe(false);
  });
});
