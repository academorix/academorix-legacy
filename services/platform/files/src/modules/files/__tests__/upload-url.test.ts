/**
 * @file upload-url.test.ts
 * @description Purpose: the upload token is never in a path segment of the upload URL (ACA-2952
 * trace leak f2). Boundary: pure; no Encore runtime. Runtime: vitest. Governing contract:
 * apps/academorix/docs/src/internal/standards/security.md.
 */
import { describe, expect, it } from "vitest";

import { UPLOAD_TOKEN_PARAM, uploadTokenOf, uploadUrlFor } from "../actions/upload-url";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";

describe("the upload URL (trace leak f2)", () => {
  it("carries the token in the query only, never in a path segment", () => {
    const url = new URL(uploadUrlFor("https://api.example.test/", TOKEN));
    expect(url.pathname).toBe("/file-uploads");
    for (const segment of url.pathname.split("/")) expect(segment).not.toContain(TOKEN);
    expect(url.searchParams.get(UPLOAD_TOKEN_PARAM)).toBe(TOKEN);
  });

  it("reads the token back from the request URL, and nothing from a path form", () => {
    const url = new URL(uploadUrlFor("https://api.example.test", TOKEN));
    expect(uploadTokenOf(`${url.pathname}${url.search}`)).toBe(TOKEN);
    expect(uploadTokenOf(`/file-uploads/${TOKEN}`)).toBe("");
    expect(uploadTokenOf("/file-uploads")).toBe("");
    expect(uploadTokenOf(undefined)).toBe("");
  });
});
