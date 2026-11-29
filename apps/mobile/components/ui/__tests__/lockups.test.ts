import { describe, expect, it } from "vitest";

import { LOCKUPS, LOCKUP_NAME, type LockupProduct } from "../lockups";

const products = Object.keys(LOCKUP_NAME) as LockupProduct[];

describe("product lockups", () => {
  it("names the four products by the brand's own words", () => {
    expect(products.sort()).toEqual(["pay", "shop", "showcase", "studio"]);
    for (const p of products) expect(LOCKUP_NAME[p]).toMatch(/ by Academorix$/);
  });

  it("has an entry, with a usable ratio, for every named product", () => {
    for (const p of products) {
      expect(LOCKUPS[p]).toBeDefined();
      expect(LOCKUPS[p].ratio).toBeGreaterThan(0);
    }
  });

  it("a product has artwork for both grounds or for neither, never one", () => {
    for (const p of products) {
      const { light, dark } = LOCKUPS[p];
      expect(light === null).toBe(dark === null);
    }
  });
});
