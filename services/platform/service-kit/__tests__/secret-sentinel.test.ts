import { describe, expect, it } from "vitest";

import { presentSecret, UNSET_SECRET } from "../secret-sentinel";

/*
 * ACA-2736 — the reserved "unset" secret value (pure; readAppSecret applies the same helper to
 * every secret it reads, and itself stays undefined under `encore test`, secrets.test.ts).
 */

describe("presentSecret", () => {
  it("reads the exact reserved value as missing", () => {
    expect(UNSET_SECRET).toBe("unset");
    expect(presentSecret("unset")).toBeUndefined();
  });

  it("reads no value and an empty value as missing", () => {
    expect(presentSecret("")).toBeUndefined();
    expect(presentSecret(undefined)).toBeUndefined();
    expect(presentSecret(null)).toBeUndefined();
  });

  it("passes a real value through unchanged", () => {
    expect(presentSecret("4f9c2a1e0b7d")).toBe("4f9c2a1e0b7d");
    expect(presentSecret('{"kty":"OKP","crv":"Ed25519"}')).toBe('{"kty":"OKP","crv":"Ed25519"}');
  });

  it("matches exactly: no trim, no case folding", () => {
    expect(presentSecret("Unset")).toBe("Unset");
    expect(presentSecret("UNSET")).toBe("UNSET");
    expect(presentSecret(" unset")).toBe(" unset");
    expect(presentSecret("unset ")).toBe("unset ");
    expect(presentSecret("unset\n")).toBe("unset\n");
  });
});
