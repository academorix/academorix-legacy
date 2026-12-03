/**
 * @file upload-token.test.ts
 * @description Purpose: pins the test helper `tokenOf` (upload-token.ts) to the upload URL shape
 * the product mints, so a refusal test can only read a real token. Boundary: pure, no Encore, no
 * I/O. Runtime: node (vitest). Governing contract: upload-url.ts (ACA-2952 f2; ACA-4015).
 */

import { describe, expect, it } from "vitest";

import { uploadTokenOf, uploadUrlFor } from "../actions/upload-url";
import { tokenOf } from "./upload-token";

const TOKEN = "A".repeat(42) + "_";

describe("tokenOf (ACA-4015)", () => {
  it("reads the token a minted upload URL carries, the same one the endpoint reads", () => {
    const url = uploadUrlFor("http://localhost:4000/", TOKEN);
    expect(tokenOf(url)).toBe(TOKEN);
    const u = new URL(url);
    expect(uploadTokenOf(u.pathname + u.search)).toBe(tokenOf(url));
  });

  it("throws on a missing URL and on a URL with no `t`, never answering a quiet wrong token", () => {
    expect(() => tokenOf(null)).toThrow("expected an upload URL that carries its token");
    expect(() => tokenOf(undefined)).toThrow();
    expect(() => tokenOf("http://localhost:4000/file-uploads")).toThrow();
    // The retired path form carries no `t`: it fails here, not as a 404 later.
    expect(() => tokenOf(`http://localhost:4000/file-uploads/${TOKEN}`)).toThrow();
  });

  it("the old last-path-segment read is not a token (why the refusal tests passed on nothing)", () => {
    const url = uploadUrlFor("http://localhost:4000", TOKEN);
    const old = url.split("/").pop()!;
    expect(old).not.toBe(TOKEN);
    expect(old).toMatch(/^file-uploads\?t=/);
  });
});
