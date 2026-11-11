import { describe, expect, it } from "vitest";

import { isFormerSiteHost, isSiteHost, isSiteUrl, siteUrlIn } from "./site-hosts";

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
    expect(isSiteUrl("https://app.academorix.com/x", apexes)).toBe(false);
    expect(isSiteUrl("not a url", apexes)).toBe(false);
    expect(isSiteUrl(null, apexes)).toBe(false);
  });

  it("finds a site URL in any redirect field of a body or query", () => {
    expect(
      siteUrlIn({ email: "a@b.c", callbackURL: "https://x.sites.academorix.com/p" }, apexes),
    ).toBe("https://x.sites.academorix.com/p");
    expect(
      siteUrlIn({ redirectTo: " https://x.sites-staging.academorix.com " }, apexes),
    ).not.toBeNull();
    expect(siteUrlIn({ callbackURL: "https://app.academorix.com/" }, apexes)).toBeNull();
    expect(
      siteUrlIn({ callbackURL: "/dashboard", name: "sites.academorix.com" }, apexes),
    ).toBeNull();
    expect(siteUrlIn(undefined, apexes)).toBeNull();
  });
});
