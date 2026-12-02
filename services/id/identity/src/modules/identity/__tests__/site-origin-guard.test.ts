import { describe, expect, it } from "vitest";

import { configFor } from "../../../../../../platform/service-kit/env-config";
import { resolveAuth } from "../services/auth.service";
import {
  isTrustedCallbackURL,
  isTrustedUrlFor,
  trustedOriginsFor,
} from "../services/better-auth.service";
import {
  apiOriginRule,
  isSiteOrigin,
  queryFields,
  siteRefusal,
} from "../functions/site-origin-guard.function";

/*
 * Review S1 (ADR-0021 §4): academy websites live under academorix.com for now, inside the
 * `https://*.academorix.com` trusted-origin and CORS entries. They are never a trusted origin of
 * sign-in or of the API.
 */

const SITE = "https://x.sites.academorix.com";
const STAGING_SITE = "https://x.sites-staging.academorix.com";
/** Staging's primary site host (ACA-2171): one label under academorix.com, inside `*.academorix.com`. */
const STAGING_PRIMARY = "https://falcons-sites-staging.academorix.com";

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
    // Production's own hosts are callbacks there (ACA-2766: each environment trusts its own hosts,
    // so they are checked against production's configuration, not the test run's).
    const prod = configFor("production", "https://api.academorix.com", "production-aws");
    const prodOrigins = trustedOriginsFor(prod.trustedOrigins, false, [
      prod.consoleUrl,
      prod.authUrl,
      prod.opsUrl,
    ]);
    for (const url of [
      "https://console.academorix.com/",
      "https://auth.academorix.com/reset-password",
      "https://falcons.academorix.com/teams",
    ]) {
      expect(isTrustedUrlFor(url, prodOrigins, prod.untrustedHosts), url).toBe(true);
      // ...and never in another environment: the test run trusts its local hosts only.
      expect(isTrustedCallbackURL(url), url).toBe(false);
    }
    // A staging host is never a production callback.
    for (const url of [
      "https://staging.console.academorix.com/",
      "https://staging.ops.academorix.com/reset-password",
    ])
      expect(isTrustedUrlFor(url, prodOrigins, prod.untrustedHosts), url).toBe(false);
  });
});

describe("a site host is not an Origin of sign-in", () => {
  it("names the Origin first, then any redirect field", () => {
    expect(isSiteOrigin(SITE)).toBe(true);
    expect(isSiteOrigin(STAGING_SITE)).toBe(true);
    expect(isSiteOrigin(STAGING_PRIMARY)).toBe(true);
    expect(isSiteOrigin("https://console.academorix.com")).toBe(false);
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
    expect(siteRefusal({ body: { callbackURL: "https://console.academorix.com/" } })).toBeNull();
  });

  it("staging's primary site host <slug>-sites-staging.academorix.com is a site, at any depth (ACA-2171)", () => {
    for (const url of [
      `${STAGING_PRIMARY}/`,
      "https://FALCONS-SITES-STAGING.academorix.com/programs",
      "https://a.b-sites-staging.academorix.com/",
    ]) {
      expect(isTrustedCallbackURL(url), url).toBe(false);
      expect(isSiteOrigin(new URL(url).origin), url).toBe(true);
    }
    expect(siteRefusal({ origin: STAGING_PRIMARY })).toBe("origin");
    expect(
      siteRefusal({
        origin: "https://auth.academorix.com",
        body: { callbackURL: `${STAGING_PRIMARY}/welcome` },
      }),
    ).toBe("callback");
    expect(apiOriginRule({ origin: STAGING_PRIMARY, cookie: "x.session_token=1" })).toBe("refuse");
    expect(apiOriginRule({ origin: STAGING_PRIMARY })).toBe("anonymous");
  });

  it("reads a verification link's query", () => {
    expect(
      queryFields(`/auth/verify-email?token=t&callbackURL=${encodeURIComponent(`${SITE}/p`)}`),
    ).toEqual({ token: "t", callbackURL: `${SITE}/p` });
    expect(queryFields(undefined)).toEqual({});
  });
});

describe("a site host is not an Origin of the API", () => {
  const cookie = "__Secure-better-auth.session_token=anything";

  it("a site Origin carrying a credential is refused on every endpoint", async () => {
    for (const origin of [SITE, STAGING_SITE]) {
      await expect(resolveAuth({ origin, cookie })).rejects.toMatchObject({
        code: "permission_denied",
      });
      await expect(resolveAuth({ origin, authorization: "Bearer anything" })).rejects.toMatchObject(
        {
          code: "permission_denied",
        },
      );
      expect(apiOriginRule({ origin, cookie })).toBe("refuse");
    }
  });

  it("a site Origin with no credential is anonymous, so public endpoints still answer", async () => {
    // `unauthenticated` from the handler = Encore runs an `auth: false` endpoint anonymously.
    for (const origin of [SITE, STAGING_SITE]) {
      await expect(resolveAuth({ origin })).rejects.toMatchObject({ code: "unauthenticated" });
      // Cookies that are not the session (currency, ad attribution) are not a credential.
      await expect(
        resolveAuth({ origin, cookie: "amx-currency=AED; amx_ad=1" }),
      ).rejects.toMatchObject({ code: "unauthenticated" });
      expect(apiOriginRule({ origin })).toBe("anonymous");
    }
  });

  it("Origin: null never authenticates from the cookie, and never 403s (review R5)", async () => {
    // A stale cookie on a cross-origin redirect: anonymous, so a public pay link still opens.
    await expect(resolveAuth({ origin: "null", cookie })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(apiOriginRule({ origin: "null", cookie })).toBe("anonymous");
    // With a bearer credential, or without a session cookie, it is judged as before.
    expect(apiOriginRule({ origin: "null", cookie, authorization: "Bearer t" })).toBe("proceed");
    expect(apiOriginRule({ origin: "null", cookie: "amx-currency=AED" })).toBe("proceed");
    await expect(
      resolveAuth({ origin: "null", cookie, authorization: "Bearer not-a-real-token" }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
    // Sign-in itself still refuses the pair.
    expect(siteRefusal({ origin: "null", cookie })).toBe("origin");
    expect(siteRefusal({ origin: "null", cookie: "amx-currency=AED" })).toBeNull();
  });

  it("a callback spelled to dodge a prefix check is still refused (review R1)", () => {
    for (const callbackURL of ["ht\ttps://x.sites.academorix.com/p", "//x.sites.academorix.com/p"])
      expect(siteRefusal({ body: { callbackURL } })).toBe("callback");
  });

  it("the sign-in guard lets a non-redirect string through, at any depth", () => {
    // `/auth/update-user` with a picture hosted on an academy website is the member's own data.
    expect(siteRefusal({ body: { name: "Sara", image: `${SITE}/me.png` } })).toBeNull();
    expect(siteRefusal({ body: { data: { website: SITE } }, query: { ref: SITE } })).toBeNull();
    // A redirect field is still refused, nested too.
    expect(siteRefusal({ body: { options: { redirectTo: `${SITE}/x` } } })).toBe("callback");
    expect(siteRefusal({ query: { errorCallbackURL: `${SITE}/x` } })).toBe("callback");
  });

  it("another origin is judged on its credentials as before", async () => {
    await expect(resolveAuth({ origin: "https://console.academorix.com" })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(apiOriginRule({ origin: "https://console.academorix.com", cookie })).toBe("proceed");
    expect(apiOriginRule({})).toBe("proceed");
  });
});
