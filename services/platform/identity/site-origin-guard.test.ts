import { describe, expect, it } from "vitest";

import { resolveAuth } from "./auth";
import { isTrustedCallbackURL } from "./better-auth";
import { isSiteOrigin, queryFields, siteRefusal } from "./site-origin-guard";

/*
 * Review S1 (ADR-0021 §4): academy websites live under academorix.com for now, inside the
 * `https://*.academorix.com` trusted-origin and CORS entries. They are never a trusted origin of
 * sign-in or of the API.
 */

const SITE = "https://x.sites.academorix.com";
const STAGING_SITE = "https://x.sites-staging.academorix.com";

describe("a site host is not a callback URL", () => {
  it("refuses a site URL, keeps console and workspace hosts", () => {
    for (const url of [
      `${SITE}/programs`,
      `${SITE}`,
      `${STAGING_SITE}/`,
      "https://sites.academorix.com/",
      "https://a.b.sites.academorix.com/x",
    ])
      expect(isTrustedCallbackURL(url)).toBe(false);
    for (const url of [
      "https://app.academorix.com/",
      "https://auth.academorix.com/reset-password",
      "https://falcons.academorix.com/teams",
    ])
      expect(isTrustedCallbackURL(url)).toBe(true);
  });
});

describe("a site host is not an Origin of sign-in", () => {
  it("names the Origin first, then any redirect field", () => {
    expect(isSiteOrigin(SITE)).toBe(true);
    expect(isSiteOrigin(STAGING_SITE)).toBe(true);
    expect(isSiteOrigin("https://app.academorix.com")).toBe(false);
    expect(isSiteOrigin(undefined)).toBe(false);

    expect(siteRefusal({ origin: SITE })).toBe("origin");
    expect(siteRefusal({ origin: "https://auth.academorix.com" })).toBeNull();
    expect(
      siteRefusal({
        origin: "https://auth.academorix.com",
        body: { email: "a@b.c", callbackURL: `${SITE}/welcome` },
      }),
    ).toBe("callback");
    expect(siteRefusal({ query: { token: "t", callbackURL: `${STAGING_SITE}/` } })).toBe(
      "callback",
    );
    expect(siteRefusal({ body: { callbackURL: "https://app.academorix.com/" } })).toBeNull();
  });

  it("reads a verification link's query", () => {
    expect(
      queryFields(`/auth/verify-email?token=t&callbackURL=${encodeURIComponent(`${SITE}/p`)}`),
    ).toEqual({ token: "t", callbackURL: `${SITE}/p` });
    expect(queryFields(undefined)).toEqual({});
  });
});

describe("a site host is not an Origin of the API", () => {
  it("the authHandler refuses a site Origin before looking at any credential", async () => {
    for (const origin of [SITE, STAGING_SITE]) {
      await expect(
        resolveAuth({ origin, cookie: "__Secure-better-auth.session_token=anything" }),
      ).rejects.toMatchObject({ code: "permission_denied" });
      await expect(resolveAuth({ origin, authorization: "Bearer anything" })).rejects.toMatchObject(
        {
          code: "permission_denied",
        },
      );
    }
  });

  it("refuses Origin: null with a cookie session, on the API and on sign-in (review R5)", async () => {
    const cookie = "__Secure-better-auth.session_token=anything";
    await expect(resolveAuth({ origin: "null", cookie })).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect(siteRefusal({ origin: "null", cookie })).toBe("origin");
    // Without a session cookie, or with a bearer credential, `Origin: null` is not this rule's.
    expect(siteRefusal({ origin: "null", cookie: "amx-currency=AED" })).toBeNull();
    await expect(resolveAuth({ origin: "null" })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    await expect(
      resolveAuth({ origin: "null", cookie, authorization: "Bearer not-a-real-token" }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("a callback spelled to dodge a prefix check is still refused (review R1)", () => {
    for (const callbackURL of ["ht\ttps://x.sites.academorix.com/p", "//x.sites.academorix.com/p"])
      expect(siteRefusal({ body: { callbackURL } })).toBe("callback");
  });

  it("another origin is judged on its credentials as before", async () => {
    await expect(resolveAuth({ origin: "https://app.academorix.com" })).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });
});
