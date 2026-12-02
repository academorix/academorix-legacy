import { describe, expect, it } from "vitest";
import { pgArrayLiteral } from "@academorix/db";

/*
 * ACA-1513: the assistant-attachment reads bind their id and hash lists as ONE parameter. A JS
 * array would be written into the SQL as a comma list ('a', 'b') by `em.execute` and Postgres would
 * refuse the statement (22P02 for one element, 42601 for more). The builder is the shared
 * `pgArrayLiteral` from @academorix/db (ACA-3001).
 */
describe("pgArrayLiteral", () => {
  it("writes several uuids as one array literal", () => {
    expect(
      pgArrayLiteral([
        "0b1c9a3e-7d44-4e0a-9f55-2d6c1a8e3b70",
        "5f2a8c11-3b9e-4d67-8a40-6e1d9c2b7f03",
        "c4e7d2a9-1f60-4b38-a5d2-90b3e8f1c6a4",
      ]),
    ).toBe(
      '{"0b1c9a3e-7d44-4e0a-9f55-2d6c1a8e3b70","5f2a8c11-3b9e-4d67-8a40-6e1d9c2b7f03","c4e7d2a9-1f60-4b38-a5d2-90b3e8f1c6a4"}',
    );
  });

  it("writes several hashes and purposes as one array literal each", () => {
    const sha = "ab".repeat(32);
    expect(pgArrayLiteral([sha, "cd".repeat(32)])).toBe(`{"${sha}","${"cd".repeat(32)}"}`);
    expect(pgArrayLiteral(["medical_media", "pickup_photo"])).toBe(
      '{"medical_media","pickup_photo"}',
    );
  });

  it("is a single string, never a list (what em.execute would spread)", () => {
    expect(typeof pgArrayLiteral(["a", "b", "c"])).toBe("string");
  });

  it("writes one element and the empty list", () => {
    expect(pgArrayLiteral(["only"])).toBe('{"only"}');
    expect(pgArrayLiteral([])).toBe("{}");
  });

  it("keeps a comma, a brace, a space, NULL and an empty string as plain elements", () => {
    expect(pgArrayLiteral(["a,b", "{c}", "d e", "NULL", ""])).toBe('{"a,b","{c}","d e","NULL",""}');
  });

  it("escapes a backslash and a double quote", () => {
    expect(pgArrayLiteral(['a"b', "c\\d"])).toBe('{"a\\"b","c\\\\d"}');
  });
});
