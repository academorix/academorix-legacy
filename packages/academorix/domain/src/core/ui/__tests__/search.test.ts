import { describe, expect, it } from "vitest";

import { likePattern, parseSearchRequest } from "../search";

describe("parseSearchRequest", () => {
  it("trims and defaults the limit", () => {
    expect(parseSearchRequest("  jo ", undefined)).toEqual({ term: "jo", limit: 5 });
  });
  it("rejects short, long and out-of-range input", () => {
    expect(parseSearchRequest("a", undefined)).toEqual({ error: "q needs 2+ characters" });
    expect(parseSearchRequest(undefined, undefined)).toHaveProperty("error");
    expect(parseSearchRequest("x".repeat(81), undefined)).toEqual({ error: "q is too long" });
    expect(parseSearchRequest("jo", 0)).toEqual({ error: "limit is 1–10" });
    expect(parseSearchRequest("jo", 11)).toEqual({ error: "limit is 1–10" });
    expect(parseSearchRequest("jo", 1.5)).toEqual({ error: "limit is 1–10" });
    expect(parseSearchRequest("jo", 10)).toEqual({ term: "jo", limit: 10 });
  });
});

describe("likePattern", () => {
  it("escapes LIKE wildcards", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
    expect(likePattern("INV-12")).toBe("%INV-12%");
  });
});
