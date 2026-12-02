/**
 * @file fragment-link.test.ts
 * @description Purpose: the emailed link pages (marketing and lead unsubscribe, the opt-in confirm)
 * carry their token in the fragment, never a path segment (ACA-2952 trace leak f2). Boundary: pure;
 * no Encore runtime. Runtime: vitest.
 */
import { describe, expect, it } from "vitest";

import {
  fragmentForm,
  fragmentLinkUrl,
  legacyLinkLocation,
  linkPageHeaders,
  oneClickUrl,
  postedLinkToken,
} from "../fragment-link";

const TOKEN = "ten_01JX.fake-unsubscribe-token-0000000001";
const PAGES = ["/marketing/unsubscribe", "/people/leads/unsubscribe", "/marketing/confirm"];

describe("emailed link pages (trace leak f2)", () => {
  it("the emailed link keeps the token out of every path segment and out of the query", () => {
    for (const page of PAGES) {
      const url = new URL(fragmentLinkUrl("https://api.academorix.com/", page, TOKEN));
      expect(url.pathname).toBe(page);
      for (const segment of url.pathname.split("/"))
        expect(segment).not.toContain("fake-unsubscribe");
      expect(url.search).toBe("");
      expect(new URLSearchParams(url.hash.slice(1)).get("t")).toBe(TOKEN);
    }
  });

  it("the one-click header URL moves the token to the query of the same page (never the path)", () => {
    const link = fragmentLinkUrl("https://api.academorix.com", "/marketing/unsubscribe", TOKEN);
    const header = new URL(oneClickUrl(link));
    expect(header.pathname).toBe("/marketing/unsubscribe");
    expect(header.hash).toBe("");
    expect(header.searchParams.get("t")).toBe(TOKEN);
    expect(oneClickUrl("https://console.academorix.com/notifications/preferences")).toBe(
      "https://console.academorix.com/notifications/preferences",
    );
  });

  it("a POST reads the token from the form body, else the one-click query; never twice", () => {
    expect(postedLinkToken("/marketing/unsubscribe", `t=${encodeURIComponent(TOKEN)}`)).toBe(TOKEN);
    expect(
      postedLinkToken(
        `/marketing/unsubscribe?t=${encodeURIComponent(TOKEN)}`,
        "List-Unsubscribe=One-Click",
      ),
    ).toBe(TOKEN);
    expect(postedLinkToken("/marketing/unsubscribe", "t=a&t=b")).toBe("");
    expect(postedLinkToken("/marketing/unsubscribe?t=a&t=b", "")).toBe("");
    expect(postedLinkToken("/marketing/unsubscribe", "")).toBe("");
  });

  it("an old path link is sent once to the fragment form of the same page", () => {
    expect(legacyLinkLocation("/marketing/unsubscribe", TOKEN)).toBe(
      `/marketing/unsubscribe#t=${encodeURIComponent(TOKEN)}`,
    );
  });

  it("the page never holds the token; it is no-store, no Referer, noindex, nonce-only script", () => {
    const form = fragmentForm("Unsubscribe", "abc");
    expect(form).not.toContain(TOKEN);
    expect(form).toContain('<script nonce="abc">');
    expect(form).toContain("history.replaceState");
    const h = linkPageHeaders("abc");
    expect(h["referrer-policy"]).toBe("no-referrer");
    expect(h["cache-control"]).toBe("no-store");
    expect(h["x-robots-tag"]).toBe("noindex, nofollow");
    expect(h["content-security-policy"]).toContain("script-src 'nonce-abc'");
    expect(h["content-security-policy"]).toContain("form-action 'self'");
  });
});
