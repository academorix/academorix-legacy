import { describe, expect, it } from "vitest";

import {
  buildAuthorizeUrl,
  codeChallengeS256,
  createCodeVerifier,
  createState,
  startAuthorization,
  statesMatch,
} from "../pkce";

describe("PKCE", () => {
  it("matches the RFC 7636 appendix B vector", async () => {
    expect(await codeChallengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("creates verifiers from the unreserved alphabet within 43–128 chars", () => {
    const v = createCodeVerifier();
    expect(v).toMatch(/^[A-Za-z0-9\-._~]{64}$/);
    expect(() => createCodeVerifier(42)).toThrow(RangeError);
    expect(createState()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("builds the authorize URL with S256 + state and compares state in constant time", async () => {
    const start = await startAuthorization({
      clientId: "client-fixture",
      redirectUri: "https://api.academorix.test/integrations/footbar/callback/",
      scope: "read_from_trackers",
    });
    const u = new URL(start.url);
    expect(u.origin + u.pathname).toBe("https://api.footbar.com/oauth/authorize/");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).toBe(await codeChallengeS256(start.codeVerifier));
    expect(u.searchParams.get("state")).toBe(start.state);
    expect(u.searchParams.get("scope")).toBe("read_from_trackers");
    expect(statesMatch(start.state, start.state)).toBe(true);
    expect(statesMatch(start.state, `${start.state}x`)).toBe(false);
    expect(statesMatch(start.state, null)).toBe(false);
    expect(
      buildAuthorizeUrl({
        clientId: "c",
        redirectUri: "https://x.test/cb",
        codeChallenge: "cc",
        state: "s",
      }),
    ).not.toContain("scope=");
  });
});
