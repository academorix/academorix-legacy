import { describe, expect, it } from "vitest";

import {
  addPolicyPage,
  emptySite,
  SITE_LIMITS,
  SITE_POLICY_KINDS,
  SITE_POLICY_PATHS,
  sitePolicies,
  sitePage,
  sitePath,
  siteSeoFor,
  siteText,
  validateSite,
  type SiteDocument,
} from "../site";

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

describe("policy pages", () => {
  it("adds a titled page at the well-known path with a footer link", () => {
    const d = addPolicyPage(site(), "privacy")!;
    const page = d.pages.find((p) => p.path === "/privacy")!;
    expect(page.title.en).toBe("Privacy policy");
    expect(page.title.ar).toBeTruthy();
    expect(d.menus.footer.at(-1)).toEqual({ label: page.title, href: "/privacy" });
    expect(sitePolicies(d).map((x) => x.kind)).toEqual(["privacy"]);
  });

  it("asks for the policy text before the site is valid", () => {
    const d = addPolicyPage(site(), "terms")!;
    expect(validateSite(d).some((m) => m.includes("body"))).toBe(true);
    const terms = d.pages.find((p) => p.path === "/terms")!;
    terms.sections = [{ kind: "text", body: { en: "Fees are due monthly." } }];
    expect(validateSite(d)).toEqual([]);
  });

  it("refuses a duplicate or a full site and skips a full footer", () => {
    const once = addPolicyPage(site(), "refunds")!;
    expect(addPolicyPage(once, "refunds")).toBeNull();

    const full = site();
    while (full.pages.length < SITE_LIMITS.pages)
      full.pages.push({ path: `/p${full.pages.length}`, title: { en: "P" }, sections: [] });
    expect(addPolicyPage(full, "privacy")).toBeNull();

    const busy = site();
    busy.menus.footer = Array.from({ length: SITE_LIMITS.menuLinks }, () => ({
      label: { en: "Email" },
      href: "mailto:a@b.co",
    }));
    const d = addPolicyPage(busy, "safeguarding")!;
    expect(d.menus.footer).toHaveLength(SITE_LIMITS.menuLinks);
    expect(d.pages.some((p) => p.path === SITE_POLICY_PATHS.safeguarding)).toBe(true);
  });

  it("lists policies in kind order", () => {
    let d = site();
    for (const k of [...SITE_POLICY_KINDS].reverse()) d = addPolicyPage(d, k)!;
    expect(sitePolicies(d).map((x) => x.kind)).toEqual([...SITE_POLICY_KINDS]);
  });
});
