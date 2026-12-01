import { describe, expect, it } from "vitest";

import {
  hasSessionCookie,
  isFormerSiteHost,
  isOpaqueOriginWithSession,
  isSiteHost,
  isSiteUrl,
  pointsAtSite,
  siteHostPrefix,
  siteRedirectIn,
  siteSlugHost,
} from "../site-hosts";

describe("join apexes: <slug>-sites-staging.academorix.com (ACA-2171, CTO 27 Nov)", () => {
  const join = "-sites-staging.academorix.com";

  it("mints the slug host on one DNS label; a dotted apex keeps its level", () => {
    expect(siteSlugHost("falcons", join)).toBe("falcons-sites-staging.academorix.com");
    expect(siteSlugHost("falcons", "academorix.site")).toBe("falcons.academorix.site");
    expect(siteSlugHost("falcons", "")).toBeNull();
  });

  it("reads what stands in front of the apex; nothing for another apex or the bare suffix", () => {
    expect(siteHostPrefix("Falcons-Sites-Staging.academorix.com:443", join)).toBe("falcons");
    expect(siteHostPrefix("falcons-sites-staging.academorix.com.", join)).toBe("falcons");
    // Multi-label forms come back whole: a slug lookup refuses them, a refusal takes them.
    expect(siteHostPrefix("a.b-sites-staging.academorix.com", join)).toBe("a.b");
    for (const h of [
      "falcons.sites-staging.academorix.com",
      "sites-staging.academorix.com",
      "-sites-staging.academorix.com",
      "falcons-sites-staging.academorix.com.evil.example",
      "falcons-sites-staging.academorix.online",
      "falcons.academorix.com",
    ])
      expect(siteHostPrefix(h, join), h).toBeNull();
    expect(siteHostPrefix("falcons.sites.academorix.com", "sites.academorix.com")).toBe("falcons");
    expect(siteHostPrefix("falcons.sites.academorix.com", "")).toBeNull();
  });

  it("a join apex host is a site host (never a trusted origin), however deep", () => {
    for (const h of [
      "falcons-sites-staging.academorix.com",
      "a.b-sites-staging.academorix.com",
      "X-SITES-STAGING.academorix.com:443",
    ])
      expect(isSiteHost(h, [join]), h).toBe(true);
    for (const h of [
      "staging.console.academorix.com",
      "falcons.academorix.com",
      "sites-staging.academorix.com.evil.example",
      "falcons-sites-staging.academorix.com.evil.example",
    ])
      expect(isSiteHost(h, [join]), h).toBe(false);
    expect(isSiteUrl("https://falcons-sites-staging.academorix.com/programs", [join])).toBe(true);
    expect(pointsAtSite("//falcons-sites-staging.academorix.com/p", [join])).toBe(true);
  });

  it("a former join apex redirects like a dotted one", () => {
    expect(isFormerSiteHost("falcons-sites-staging.academorix.com", [join])).toBe(true);
    expect(isFormerSiteHost("falcons.sites-staging.academorix.com", [join])).toBe(false);
  });
});

describe("isFormerSiteHost (ADR-0021 §4: an apex change)", () => {
  const former = ["sites.academorix.com"];

  it("is true only for a host under a former apex", () => {
    expect(isFormerSiteHost("Falcons.sites.academorix.com:443", former)).toBe(true);
    expect(isFormerSiteHost("falcons.sites.academorix.com.", former)).toBe(true);
    expect(isFormerSiteHost("falcons.academorix.example", former)).toBe(false);
    expect(isFormerSiteHost("sites.academorix.com", former)).toBe(false);
    expect(isFormerSiteHost("evilsites.academorix.com", former)).toBe(false);
  });

  it("is never true while no apex has been left", () => {
    expect(isFormerSiteHost("falcons.sites.academorix.com", [])).toBe(false);
    expect(isFormerSiteHost("falcons.sites.academorix.com", [""])).toBe(false);
  });
});

describe("isSiteHost on the sites' own domains (ACA-2095)", () => {
  const apexes = [
    "academorix.site",
    "academorix.online",
    "sites.academorix.com",
    "sites-staging.academorix.com",
  ];

  it("matches both environments' apexes, their slug hosts and the former hosts", () => {
    for (const h of [
      "academorix.site",
      "falcons.academorix.site",
      "FALCONS.Academorix.Site:443",
      "falcons.academorix.online",
      "falcons.sites.academorix.com",
      "falcons.sites-staging.academorix.com",
    ])
      expect(isSiteHost(h, apexes)).toBe(true);
    for (const h of [
      "academorix.com",
      "falcons.academorix.com",
      "evilacademorix.site",
      "academorix.site.evil.test",
    ])
      expect(isSiteHost(h, apexes)).toBe(false);
  });
});

describe("isSiteHost / isSiteUrl (review S1: a site host is never a trusted origin)", () => {
  const apexes = ["sites.academorix.com", "sites-staging.academorix.com"];

  it("matches the apex and every host under it, in either environment", () => {
    for (const h of [
      "sites.academorix.com",
      "x.sites.academorix.com",
      "a.b.sites.academorix.com",
      "X.Sites.Academorix.com:443",
      "falcons.sites-staging.academorix.com",
    ])
      expect(isSiteHost(h, apexes)).toBe(true);
  });

  it("leaves the console, auth, workspace and look-alike hosts alone", () => {
    for (const h of [
      "console.academorix.com",
      "app.academorix.com",
      "auth.academorix.com",
      "falcons.academorix.com",
      "mysites.academorix.com",
      "sites.academorix.com.evil.example",
      "academorix.com",
    ])
      expect(isSiteHost(h, apexes)).toBe(false);
  });

  it("reads a URL or an Origin value", () => {
    expect(isSiteUrl("https://x.sites.academorix.com/programs", apexes)).toBe(true);
    expect(isSiteUrl("https://x.sites.academorix.com", apexes)).toBe(true);
    expect(isSiteUrl("https://console.academorix.com/x", apexes)).toBe(false);
    expect(isSiteUrl("not a url", apexes)).toBe(false);
    expect(isSiteUrl(null, apexes)).toBe(false);
  });

  it("finds a site URL in a redirect field of a body or query, at any depth", () => {
    expect(
      siteRedirectIn({ email: "a@b.c", callbackURL: "https://x.sites.academorix.com/p" }, apexes),
    ).toBe("https://x.sites.academorix.com/p");
    expect(
      siteRedirectIn({ redirectTo: " https://x.sites-staging.academorix.com " }, apexes),
    ).not.toBeNull();
    for (const key of [
      "errorCallbackURL",
      "newUserCallbackURL",
      "requestSignUpCallbackURL",
      "redirectURL",
      "redirectURI",
      "redirect_uri",
    ])
      expect(
        siteRedirectIn({ [key]: "https://x.sites.academorix.com/" }, apexes),
        key,
      ).not.toBeNull();
    // Nested (a plugin's options object, an array of them).
    expect(
      siteRedirectIn({ a: { b: [{ callbackURL: "//x.sites.academorix.com/p" }] } }, apexes),
    ).toBe("//x.sites.academorix.com/p");
    expect(siteRedirectIn({ callbackURL: "https://console.academorix.com/" }, apexes)).toBeNull();
    expect(siteRedirectIn({ callbackURL: "/dashboard" }, apexes)).toBeNull();
    expect(siteRedirectIn(undefined, apexes)).toBeNull();
  });

  it("leaves every other string alone: only redirect targets are its business", () => {
    // A profile picture hosted on an academy website is the member's own data.
    expect(
      siteRedirectIn({ name: "Sara", image: "https://x.sites.academorix.com/me.png" }, apexes),
    ).toBeNull();
    expect(
      siteRedirectIn({ data: { website: "https://x.sites.academorix.com" }, note: "x" }, apexes),
    ).toBeNull();
  });
});

describe("redirect values are parsed as a browser parses them (review R1)", () => {
  const apexes = ["sites.academorix.com", "sites-staging.academorix.com"];

  it("a tab, a newline, whitespace, case or backslashes never hide a site URL", () => {
    for (const v of [
      "ht\ttps://x.sites.academorix.com/p",
      "https://x.sites.acade\nmorix.com/p",
      "  https://x.sites.academorix.com/p",
      "\thttps://x.sites.academorix.com/p",
      "HTTPS://X.SITES.ACADEMORIX.COM/p",
      "//x.sites.academorix.com/p",
      "\\\\x.sites.academorix.com/p",
      "/\\x.sites.academorix.com/p",
      "https:x.sites.academorix.com/p",
      "http://x.sites-staging.academorix.com",
    ]) {
      expect(pointsAtSite(v, apexes), JSON.stringify(v)).toBe(true);
      expect(siteRedirectIn({ callbackURL: v }, apexes), JSON.stringify(v)).toBe(v);
    }
  });

  it("paths, words and other hosts are left alone", () => {
    for (const v of [
      "/dashboard",
      "dashboard?next=/x",
      "sites.academorix.com",
      "//console.academorix.com/x",
      "https://console.academorix.com/?to=https://x.sites.academorix.com",
      "academorix://magic-link",
      "",
    ])
      expect(pointsAtSite(v, apexes), JSON.stringify(v)).toBe(false);
  });
});

describe("Origin: null with a cookie session (review R5)", () => {
  const session = "theme=dark; __Secure-better-auth.session_token=abc.def";

  it("is refused only as that pair", () => {
    expect(isOpaqueOriginWithSession("null", session)).toBe(true);
    expect(isOpaqueOriginWithSession(" NULL ", "better-auth.session_token=abc")).toBe(true);
    // No session cookie, a real origin, or no Origin at all: not this rule's business.
    expect(isOpaqueOriginWithSession("null", "amx-currency=AED")).toBe(false);
    expect(isOpaqueOriginWithSession("null", undefined)).toBe(false);
    expect(isOpaqueOriginWithSession("https://console.academorix.com", session)).toBe(false);
    expect(isOpaqueOriginWithSession(undefined, session)).toBe(false);
  });

  it("knows staging's session cookie, named with its own prefix (ACA-2766)", () => {
    const staging = "theme=dark; __Secure-academorix-staging.session_token=abc.def";
    expect(hasSessionCookie(staging)).toBe(true);
    expect(isOpaqueOriginWithSession("null", staging)).toBe(true);
    expect(hasSessionCookie("__Secure-academorix-staging.session_data=abc")).toBe(false);
  });
});
