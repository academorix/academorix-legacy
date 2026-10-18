import { describe, expect, it } from "vitest";

import {
  emptySite,
  sitePage,
  sitePath,
  siteSeoFor,
  siteText,
  validateSite,
  type SiteDocument,
} from "./site";

const site = (): SiteDocument => ({
  defaultLocale: "en",
  menus: {
    header: [{ label: { en: "Programs", ar: "البرامج" }, href: "/programs" }],
    footer: [{ label: { en: "Email us" }, href: "mailto:hello@example.com" }],
  },
  pages: [
    { path: "/", title: { en: "Home" }, sections: [{ kind: "hero", title: { en: "Welcome" } }] },
    {
      path: "/programs",
      title: { en: "Programs" },
      sections: [{ kind: "text", body: { en: "Under 10s train on Mondays." } }],
      seo: { description: { en: "Our programs" } },
    },
  ],
  seo: { title: { en: "Falcons Academy" }, description: { en: "Youth sport" } },
});

describe("validateSite", () => {
  it("accepts a valid site and the empty site", () => {
    expect(validateSite(site())).toEqual([]);
    expect(validateSite(emptySite("Falcons", "ar"))).toEqual([]);
  });

  it("needs a home page and unique, well-formed paths", () => {
    const d = site();
    d.pages[0]!.path = "/about";
    d.pages[1]!.path = "/about";
    expect(validateSite(d)).toEqual(
      expect.arrayContaining(["pages[1]: /about is used twice", "pages: add a home page (/)"]),
    );
    d.pages[1]!.path = "/Bad Path";
    expect(validateSite(d)).toContain("pages[1]: path must look like /programs");
  });

  it("rejects unsafe or dangling links", () => {
    const d = site();
    d.menus.header.push({ label: { en: "x" }, href: "javascript:alert(1)" });
    d.menus.header.push({ label: { en: "y" }, href: "/missing" });
    d.menus.header.push({ label: { en: "z" }, href: "http://insecure.example.com" });
    const p = validateSite(d);
    expect(p).toContain("menus.header[1]: link must be a page, https://, mailto: or tel:");
    expect(p).toContain("menus.header[2]: no page at /missing");
    expect(p).toContain("menus.header[3]: link must be a page, https://, mailto: or tel:");
  });

  it("requires text in the default language and rejects unknown languages and sections", () => {
    const d = site();
    d.pages[0]!.title = { ar: "الرئيسية" };
    (d.pages[0]!.sections as unknown[]).push({ kind: "html", html: "<script>" });
    (d.seo.title as Record<string, string>).fr = "Bonjour";
    const p = validateSite(d);
    expect(p).toContain("pages[0].title: write it in en");
    expect(p).toContain("pages[0].sections[1]: unknown section html");
    expect(p).toContain("seo.title: language fr is not available");
  });

  it("checks limits, contact details and the OG image", () => {
    const d = site();
    d.pages[1]!.sections.push(
      { kind: "contact", email: "not-an-email" },
      { kind: "contact" },
      { kind: "features", items: [] },
    );
    d.seo.ogImage = "http://example.com/og.png";
    d.pages[1]!.title = { en: "x".repeat(121) };
    const p = validateSite(d);
    expect(p).toContain("pages[1].sections[1].email: not an email address");
    expect(p).toContain("pages[1].sections[2]: add an email, phone or address");
    expect(p).toContain("pages[1].sections[3]: add an item");
    expect(p).toContain("seo.ogImage: must be an https:// image address");
    expect(p).toContain("pages[1].title: longer than 120 characters");
  });
});

describe("rendering helpers", () => {
  it("normalises request paths", () => {
    expect(sitePath("")).toBe("/");
    expect(sitePath("/Programs/")).toBe("/programs");
    expect(sitePath("/a/../b")).toBeNull();
    expect(sitePage(site(), "/programs/")?.title.en).toBe("Programs");
    expect(sitePage(site(), "/nope")).toBeNull();
  });

  it("falls back to the default language, then any", () => {
    expect(siteText({ en: "Hi", ar: "مرحبا" }, "ar", "en")).toBe("مرحبا");
    expect(siteText({ en: "Hi" }, "ru", "en")).toBe("Hi");
    expect(siteText({ ar: "مرحبا" }, "ru", "en")).toBe("مرحبا");
    expect(siteText(undefined, "en", "en")).toBe("");
  });

  it("composes page SEO over site SEO", () => {
    const d = site();
    expect(siteSeoFor(d, d.pages[0]!, "en")).toEqual({
      title: "Falcons Academy",
      description: "Youth sport",
      ogImage: null,
      noIndex: false,
    });
    expect(siteSeoFor(d, d.pages[1]!, "en")).toMatchObject({
      title: "Programs · Falcons Academy",
      description: "Our programs",
    });
    d.pages[1]!.seo = { noIndex: true };
    expect(siteSeoFor(d, d.pages[1]!, "en").noIndex).toBe(true);
  });
});
