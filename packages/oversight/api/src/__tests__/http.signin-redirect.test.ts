import { describe, expect, it } from "vitest";

import {
  CODE_VERIFIER_BYTES,
  DEFAULT_AUTH_ORIGIN,
  REALM_HOST_PATH,
  base64Url,
  buildSignInRedirect,
  cleanHost,
  codeChallengeOf,
  createCodeVerifier,
  createState,
  safeReturnPath,
} from "../core/http/signin-redirect";

/*
 * The first hop of signing in to an authority's host: the sign-in host's address with `return`,
 * `state` and the PKCE challenge (RFC 7636). Pure: the random bytes are an argument.
 */

const counting = (): ((n: number) => Uint8Array) => {
  let next = 1;
  return (n) => Uint8Array.from({ length: n }, () => next++ % 256);
};

describe("base64url", () => {
  it("is RFC 4648 section 5 without padding", () => {
    const enc = (s: string) => base64Url(new TextEncoder().encode(s));
    expect(enc("")).toBe("");
    expect(enc("f")).toBe("Zg");
    expect(enc("fo")).toBe("Zm8");
    expect(enc("foo")).toBe("Zm9v");
    expect(enc("foob")).toBe("Zm9vYg");
    expect(enc("fooba")).toBe("Zm9vYmE");
    expect(enc("foobar")).toBe("Zm9vYmFy");
    // The url alphabet: `-` and `_`, never `+` `/` `=`.
    expect(base64Url(Uint8Array.of(0xfb, 0xff, 0xbf))).toBe("-_-_");
  });
});

describe("the code challenge", () => {
  it("is S256: the RFC 7636 appendix B example", () => {
    expect(codeChallengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("makes a 43-character verifier from 32 bytes, and a different one from different bytes", () => {
    const a = createCodeVerifier(counting());
    expect(a).toHaveLength(43);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(CODE_VERIFIER_BYTES).toBe(32);
    expect(createCodeVerifier((n) => new Uint8Array(n).fill(7))).not.toBe(a);
    expect(createState(counting())).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it("uses the platform's random source by default (never the same twice)", () => {
    expect(createCodeVerifier()).not.toBe(createCodeVerifier());
  });
});

describe("buildSignInRedirect", () => {
  it("names the host, the state and the challenge, and keeps the verifier for the caller", () => {
    const random = counting();
    const out = buildSignInRedirect(
      { host: "officials.nysa.example", returnTo: "/requests" },
      { random },
    );
    const url = new URL(out.url);
    expect(`${url.origin}${url.pathname}`).toBe(`${DEFAULT_AUTH_ORIGIN}${REALM_HOST_PATH}`);
    expect(url.searchParams.get("return")).toBe("officials.nysa.example");
    expect(url.searchParams.get("state")).toBe(out.state);
    expect(url.searchParams.get("code_challenge")).toBe(codeChallengeOf(out.codeVerifier));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    // The verifier and the destination never travel in the address.
    expect(out.url).not.toContain(out.codeVerifier);
    expect(out.url).not.toContain("requests");
    expect(out.returnTo).toBe("/requests");
  });

  it("cleans the host the way the server compares it, and refuses none", () => {
    expect(cleanHost("  Officials.NYSA.example.:8443 ")).toBe("officials.nysa.example");
    expect(() => buildSignInRedirect({ host: "" })).toThrow(TypeError);
    expect(() => buildSignInRedirect({ host: "a b/c" })).toThrow(TypeError);
  });

  it("drops a destination that is not a path of this app", () => {
    for (const bad of [
      "//evil.example",
      "https://evil.example/x",
      "/a\\b",
      "/auth/callback",
      "x",
      "",
    ])
      expect(safeReturnPath(bad), bad).toBe("/");
    expect(safeReturnPath(undefined)).toBe("/");
    expect(safeReturnPath("/cases?tab=open")).toBe("/cases?tab=open");
  });

  it("takes another sign-in origin and gives a new state every time", () => {
    const a = buildSignInRedirect(
      { host: "x.example" },
      { authOrigin: "https://auth.academorix.online/" },
    );
    const b = buildSignInRedirect({ host: "x.example" });
    expect(a.url.startsWith("https://auth.academorix.online/custom-host?")).toBe(true);
    expect(a.state).not.toBe(b.state);
    expect(a.codeVerifier).not.toBe(b.codeVerifier);
  });
});
