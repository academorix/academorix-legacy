import { describe, expect, it } from "vitest";

import { EMPTY_PINNED_PAGES, PINNED_PAGES_MAX, validatePinnedPages } from "../pinned-pages";

describe("validatePinnedPages", () => {
  it("accepts the empty value and nav item ids in order", () => {
    expect(validatePinnedPages(EMPTY_PINNED_PAGES)).toBeNull();
    expect(validatePinnedPages({ v: 1, ids: ["people.athletes", "money.invoices"] })).toBeNull();
  });

  it("refuses a wrong shape, a free address, a repeat and too many", () => {
    expect(validatePinnedPages(null)).toBe("must be an object");
    expect(validatePinnedPages({ v: 2, ids: [] })).toBe("must have v: 1");
    expect(validatePinnedPages({ v: 1 })).toBe("must have an ids list");
    expect(validatePinnedPages({ v: 1, ids: ["/people/athletes"] })).toBe("has an invalid id");
    expect(validatePinnedPages({ v: 1, ids: ["Athletes page"] })).toBe("has an invalid id");
    expect(validatePinnedPages({ v: 1, ids: ["a", "a"] })).toBe("has a repeated id");
    const many = Array.from({ length: PINNED_PAGES_MAX + 1 }, (_, i) => `page-${i}`);
    expect(validatePinnedPages({ v: 1, ids: many })).toBe("has too many entries");
  });
});
