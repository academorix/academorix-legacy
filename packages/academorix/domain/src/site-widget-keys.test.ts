import { describe, expect, it } from "vitest";

import {
  normaliseWidgetSite,
  widgetCount,
  widgetKeyKind,
  widgetKeyPrefix,
  widgetOriginMatches,
  widgetSiteHost,
} from "./site-widget-keys";

const KEY = "pk_live_ae1_7Gq2Hc9LmR4tVx8Nd3Wp6Kb1Ys5Fj0Ta";

describe("publishable widget keys", () => {
  it("knows a well-formed key and its kind; shows its first characters", () => {
    expect(widgetKeyKind(KEY)).toBe("live");
    expect(widgetKeyKind(KEY.replace("live", "test"))).toBe("test");
    for (const bad of ["", "pk_live_ae1_short", `${KEY}x`, KEY.replace("pk_", "sk_"), "amx_x"])
      expect(widgetKeyKind(bad), bad).toBeNull();
    expect(widgetKeyPrefix(KEY)).toBe("pk_live_ae1_7Gq2");
  });

  it("an allowed site is an origin: https, a public name, no path", () => {
    const live = (s: string) => normaliseWidgetSite(s, "live");
    expect(live("www.elitesports.example")).toEqual({ site: "https://www.elitesports.example" });
    expect(live("HTTPS://Shop.EliteSports.example/")).toEqual({
      site: "https://shop.elitesports.example",
    });
    expect(live("https://example.com:8443")).toEqual({ site: "https://example.com:8443" });
    expect(live("https://example.com:443")).toEqual({ site: "https://example.com" });
    expect(live("")).toEqual({ problem: "empty" });
    expect(live("http://blog.elitesports.example")).toEqual({ problem: "https" });
    expect(live("ftp://example.com")).toEqual({ problem: "https" });
    for (const p of [
      "https://example.com/free-trial",
      "https://example.com?x=1",
      "https://user@example.com",
    ])
      expect(live(p), p).toEqual({ problem: "path" });
    for (const h of [
      "localhost:3000",
      "https://localhost",
      "https://10.0.0.1",
      "https://intranet",
      "https://elite.sites.academorix.com",
      "https://academorix.online",
    ])
      expect(live(h), h).toMatchObject({ problem: expect.stringMatching(/host|https/) });
  });

  it("one level of wildcard, never a bare one", () => {
    expect(normaliseWidgetSite("https://*.elitesports.example", "live")).toEqual({
      site: "https://*.elitesports.example",
    });
    for (const w of [
      "*",
      "https://*",
      "*.com",
      "https://*.*.example.com",
      "https://a.*.example.com",
    ])
      expect(normaliseWidgetSite(w, "live"), w).toEqual({ problem: "wildcard" });
    expect(normaliseWidgetSite("https://*.example.com:8443", "live")).toEqual({
      problem: "wildcard",
    });
  });

  it("http only for a test key on localhost", () => {
    expect(normaliseWidgetSite("localhost:3000", "test")).toEqual({
      site: "http://localhost:3000",
    });
    expect(normaliseWidgetSite("http://127.0.0.1:8080", "test")).toEqual({
      site: "http://127.0.0.1:8080",
    });
    expect(normaliseWidgetSite("http://localhost:3000", "live")).toEqual({ problem: "https" });
    expect(normaliseWidgetSite("http://blog.elitesports.example", "test")).toEqual({
      problem: "https",
    });
  });

  it("matches the embedding page exactly, or one label under a wildcard", () => {
    const w = "https://*.elitesports.example";
    expect(widgetOriginMatches(w, "https://blog.elitesports.example")).toBe(true);
    expect(widgetOriginMatches(w, "https://elitesports.example")).toBe(false);
    expect(widgetOriginMatches(w, "https://a.b.elitesports.example")).toBe(false);
    expect(widgetOriginMatches(w, "http://blog.elitesports.example")).toBe(false);
    expect(widgetOriginMatches(w, "https://blog.elitesports.example:8443")).toBe(false);
    expect(widgetOriginMatches(w, "https://blog.elitesports.example.evil")).toBe(false);
    const e = "https://www.elitesports.example";
    expect(widgetOriginMatches(e, e)).toBe(true);
    expect(widgetOriginMatches(e, "https://www.elitesports.example:444")).toBe(false);
    expect(widgetSiteHost(e)).toBe("www.elitesports.example");
  });

  it("small counts stay vague", () => {
    expect([0, 1, 9, 10, 2610].map(widgetCount)).toEqual([0, null, null, 10, 2610]);
  });
});
