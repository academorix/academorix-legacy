import { describe, expect, it } from "vitest";

import { replacementNotInDate } from "../document-new-model";

const TODAY = "2026-11-17";

describe("replacementNotInDate", () => {
  it("a replacement expiring today or earlier is not in date", () => {
    expect(replacementNotInDate("doc_1", true, "2026-11-17", TODAY)).toBe(true);
    expect(replacementNotInDate("doc_1", true, "2026-01-01", TODAY)).toBe(true);
  });
  it("a replacement expiring after today is in date", () => {
    expect(replacementNotInDate("doc_1", true, "2026-11-18", TODAY)).toBe(false);
  });
  it("a missing expiry on a type that expires is not in date", () => {
    expect(replacementNotInDate("doc_1", true, null, TODAY)).toBe(true);
  });
  it("only applies to a replacement of a type that expires", () => {
    expect(replacementNotInDate(undefined, true, null, TODAY)).toBe(false);
    expect(replacementNotInDate("doc_1", false, null, TODAY)).toBe(false);
  });
});
