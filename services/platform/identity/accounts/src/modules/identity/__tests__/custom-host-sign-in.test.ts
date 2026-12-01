import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import { cleanHost, pkceMatches, sha256url } from "../actions/custom-host-sign-in.action";

describe("custom-host sign-in helpers", () => {
  it("accepts only the S256 pre-image of the challenge", () => {
    const verifier = randomBytes(32).toString("base64url");
    const challenge = sha256url(verifier);
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches(randomBytes(32).toString("base64url"), challenge)).toBe(false);
    expect(pkceMatches("short", sha256url("short"))).toBe(false);
  });

  it("normalises hosts and refuses anything that isn't a hostname", () => {
    expect(cleanHost(" Portal.Example.com. ")).toBe("portal.example.com");
    for (const bad of ["", "localhost", "example.com:443", "https://example.com", "a/b.com"])
      expect(cleanHost(bad)).toBeNull();
  });
});

describe("POST /identity/custom-host/exchange", () => {
  it("refuses an unknown code without saying why", async () => {
    await expect(
      identity.exchangeCustomHostCode({
        host: "portal.example.com",
        code: randomBytes(32).toString("base64url"),
        codeVerifier: randomBytes(32).toString("base64url"),
      }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});
