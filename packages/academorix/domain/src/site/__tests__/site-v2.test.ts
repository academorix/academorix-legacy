import { describe, expect, it } from "vitest";

import {
  addPolicyPage,
  emptySite,
  searchConsoleToken,
  validateSite,
  type SiteDocument,
} from "../site";
import {
  isSiteV2,
  noSiteChanges,
  publicSiteView,
  safePublicSiteView,
  siteChanges,
  sitePublishProblems,
  siteSafetyProblems,
  upgradeSite,
  type SiteDocumentV2,
  type SiteHeroSectionV2,
} from "../site-v2";

/** Every v1 shape the old editor can save: each section kind, optional fields absent and set. */
const v1Corpus = (): SiteDocument[] => {
  const full: SiteDocument = {
    defaultLocale: "en",
    menus: {
      header: [
        { label: { en: "Programs", ar: "البرامج" }, href: "/programs" },
        { label: { en: "Call us" }, href: "tel:+971 4 555 0142" },
      ],
      footer: [{ label: { en: "Email us" }, href: "mailto:hello@example.com" }],
    },
    pages: [
      {
        path: "/",
        title: { en: "Home", ar: "الرئيسية" },
        sections: [
          {
            kind: "hero",
            title: { en: "Welcome", ar: "أهلا" },
            subtitle: { en: "Football for ages 5 to 16" },
            cta: { label: { en: "Book a trial" }, href: "/programs" },
          },
          { kind: "text", title: { en: "About" }, body: { en: "One.\n\nTwo." } },
          {
            kind: "features",
            title: { en: "Why us" },
            items: [
              { title: { en: "Coaches" }, body: { en: "Licensed" } },
              { title: { en: "Small" }, body: {} },
            ],
          },
          {
            kind: "cta",
            title: { en: "Join" },
            link: { label: { en: "Go" }, href: "https://example.com/join" },
          },
          {
            kind: "contact",
            email: "hello@example.com",
            phone: "+971 4 555 0142",
            address: { en: "Street 12" },
            city: { en: "Dubai" },
            country: "AE",
            social: ["https://social.example/falcons"],
          },
          {
            kind: "events",
            items: [
              {
                type: "trial",
                title: { en: "Free trial" },
                startsAt: "2026-11-21T16:30",
                endsAt: "2026-11-21T17:30",
                venue: { en: "Ground" },
                address: { en: "Street 12" },
                price: { amountMinor: 0, currency: "AED" },
                bookingUrl: "/programs",
              },
              {
                type: "camp",
                title: { en: "Camp" },
                cancelled: true,
                startsAt: "2020-01-01T08:00",
                endsAt: "2020-01-05T12:00",
                venue: { en: "Ground" },
                address: { en: "Street 12" },
              },
            ],
          },
        ],
        seo: { description: { en: "Home page" }, noIndex: false },
      },
      {
        path: "/programs",
        title: { en: "Programs" },
        sections: [{ kind: "text", body: { en: "Mondays." } }],
      },
    ],
    seo: { title: { en: "Falcons" }, ogImage: "https://cdn.example/og.png" },
  };
  const arOnly: SiteDocument = { ...emptySite("الصقور", "ar") };
  const withPolicy = addPolicyPage(emptySite("Falcons"), "privacy")!;
  withPolicy.pages[1]!.sections = [{ kind: "text", body: { en: "We keep little." } }];
  const ruMenus: SiteDocument = {
    ...emptySite("Соколы", "ru"),
    menus: { header: [], footer: [] },
  };
  return [full, arOnly, withPolicy, ruMenus, emptySite("Falcons")];
};

describe("upgradeSite (v1 → v2)", () => {
  it("every valid v1 document upgrades to a safe and publishable v2 one", () => {
    for (const v1 of v1Corpus()) {
      expect(validateSite(v1)).toEqual([]);
      const v2 = upgradeSite(v1);
      expect(isSiteV2(v2)).toBe(true);
      expect(siteSafetyProblems(v2)).toEqual([]);
      expect(sitePublishProblems(v2)).toEqual([]);
    }
  });

  it("keeps every page, section, link and text one to one, and invents nothing", () => {
    const [v1] = v1Corpus();
    const v2 = upgradeSite(v1!);
    expect(v2.header).toEqual({ links: v1!.menus.header, button: null });
    expect(v2.footer).toEqual({ links: v1!.menus.footer });
    expect(v2.announcement).toBeNull();
    expect(v2.seo).toEqual(v1!.seo);
    expect(v2.locales).toEqual(["en", "ar"]);
    expect(v2.pages.map((p) => p.path)).toEqual(v1!.pages.map((p) => p.path));
    for (const [i, page] of v2.pages.entries()) {
      expect(page.title).toEqual(v1!.pages[i]!.title);
      expect(page.sections.map(({ id: _id, ...rest }) => rest)).toEqual(v1!.pages[i]!.sections);
    }
    expect(v2.pages[0]!.sections.map((s) => s.id)).toEqual([
      "p0s0",
      "p0s1",
      "p0s2",
      "p0s3",
      "p0s4",
      "p0s5",
    ]);
  });

  it("is idempotent on v2 and deterministic", () => {
    const [v1] = v1Corpus();
    const once = upgradeSite(v1!);
    expect(upgradeSite(once)).toBe(once);
    expect(upgradeSite(v1!)).toEqual(once);
  });
});

const v2 = (): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: {
    text: { en: "Free trial week" },
    link: { label: { en: "Book" }, href: "/#trials" },
  },
  header: { links: [{ label: { en: "Programmes" }, href: "/#programmes" }], button: null },
  footer: { links: [], tagline: { en: "Football for ages 5 to 16" } },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [
        {
          id: "hero",
          kind: "hero",
          title: { en: "Train like a falcon" },
          background: "pattern",
          layout: "split",
        },
        {
          id: "nums",
          kind: "numbers",
          items: [{ value: { en: "1:10" }, label: { en: "coach to player ratio" } }],
        },
        {
          id: "progs",
          kind: "programmes",
          anchor: "programmes",
          items: [
            {
              ref: "tea_0193abcdef",
              label: { en: "Mini Falcons" },
              description: { en: "Ball mastery" },
            },
          ],
          showFee: true,
          register: { label: { en: "Register" }, href: "https://example.com/register" },
        },
        {
          id: "week",
          kind: "schedule",
          items: [{ ref: "tea_0193abcdef", label: { en: "Mini Falcons" } }],
          weekStart: "sun",
        },
        {
          id: "trials",
          kind: "trials",
          anchor: "trials",
          items: [{ ref: "evt_0193abcdef", label: { en: "Free trial, ages 5 to 7" } }],
        },
        {
          id: "fees",
          kind: "fees",
          items: [{ ref: "pln_0193abcdef", label: { en: "Juniors, monthly" } }],
        },
        {
          id: "where",
          kind: "branches",
          items: [
            { ref: "scp_0193abcdef", label: { en: "Al Barsha" }, address: { en: "Street 12" } },
          ],
        },
        {
          id: "faq",
          kind: "faq",
          items: [{ question: { en: "Can we try?" }, answer: { en: "Yes." } }],
        },
        { id: "draft", kind: "text", hidden: true, body: { en: "Not yet" } },
      ],
    },
    { id: "secret", path: "/secret", hidden: true, title: { en: "Secret" }, sections: [] },
  ],
  seo: {},
});

describe("v2 checks", () => {
  it("a complete document passes both checks", () => {
    expect(siteSafetyProblems(v2())).toEqual([]);
    expect(sitePublishProblems(v2())).toEqual([]);
  });

  it("autosave keeps half-typed work; publish asks for it", () => {
    const d = v2();
    d.pages[0]!.sections[0] = { id: "hero", kind: "hero", title: {} };
    d.pages[0]!.sections[2] = { id: "progs", kind: "programmes", items: [] };
    expect(siteSafetyProblems(d)).toEqual([]);
    const problems = sitePublishProblems(d);
    expect(problems).toContain("pages[0].sections[0].title: write it in en");
    expect(problems).toContain("pages[0].sections[2].items: add an item");
  });

  it("never stores an unsafe link, whatever the save", () => {
    for (const href of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<b>",
      " https://x.example",
      "ht\ttps://x.example",
      "//evil.example",
      "/../etc",
      "/Programs",
      "/#Bad Anchor",
      "http://insecure.example",
    ]) {
      const d = v2();
      d.header.links[0]!.href = href;
      expect(siteSafetyProblems(d), href).not.toEqual([]);
    }
  });

  it("refuses unknown kinds, bad ids, duplicate ids and record ids that aren't records", () => {
    const d = v2();
    d.pages[0]!.sections.push({ id: "hero", kind: "text", body: {} });
    (d.pages[0]!.sections as unknown[]).push({ id: "x1", kind: "html", html: "<script>" });
    (d.pages[0]!.sections[2] as { items: { ref: string; label: object }[] }).items.push(
      { ref: "pln_0193abcdef", label: { en: "a plan is not a team" } },
      { ref: "tea_0193abcdef", label: { en: "twice" } },
    );
    const p = siteSafetyProblems(d);
    expect(p.some((m) => m.includes("hero is used twice"))).toBe(true);
    expect(p.some((m) => m.includes("unknown section html"))).toBe(true);
    expect(p.some((m) => m.includes("not a record"))).toBe(true);
    expect(p.some((m) => m.includes("chosen twice"))).toBe(true);
  });

  it("no link may carry an internal id or the tenant-keyed public registration path (F12)", () => {
    for (const href of [
      "https://academorix.com/people/public/ten_0193abc/registrations",
      "https://example.com/?t=ten_0193abcdef",
      "https://example.com/a/ath_0193abcdef",
      "/people/public/x",
    ]) {
      const d = v2();
      d.header.links[0]!.href = href;
      expect(siteSafetyProblems(d).join(), href).toMatch(
        /can't be on a public page|must look like/,
      );
    }
  });

  it("refuses a document over 256 KB before anything else", () => {
    const d = v2();
    (d.pages[0]!.sections[0] as { subtitle?: object }).subtitle = { en: "x".repeat(300_000) };
    expect(siteSafetyProblems(d)).toEqual(["document: larger than 256 KB"]);
  });

  it("v1 documents are not v2", () => {
    expect(isSiteV2(emptySite("x") as never)).toBe(false);
    expect(siteSafetyProblems(emptySite("x") as never)).toEqual(["schema: must be 2"]);
  });
});

describe("publicSiteView", () => {
  it("drops hidden pages and sections and every internal record id", () => {
    const pub = publicSiteView(v2());
    expect(pub.pages.map((p) => p.path)).toEqual(["/"]);
    const ids = pub.pages[0]!.sections.map((s) => s.id);
    expect(ids).not.toContain("draft");
    const json = JSON.stringify(pub);
    expect(json).not.toMatch(/tea_|scp_|pln_|evt_|"items":\[\{"ref"|"ref"|Mini Falcons|"hidden"/);
    // Live labels travel in /sites/data, keyed by an opaque key; what the page itself needs stays.
    expect(json).toContain("Train like a falcon");
    expect(json).toContain("https://example.com/register");
  });

  it("keeps only whitelisted keys, nested ones too, whatever the stored JSON carries", () => {
    const d = v2() as unknown as Record<string, unknown> & SiteDocumentV2;
    (d.header.links[0] as unknown as Record<string, unknown>).teamId = "tea_leak000001";
    (d.pages[0]!.sections[0] as unknown as Record<string, unknown>).note = "tea_leak000002";
    (d.pages[0]!.sections[7] as unknown as { items: Record<string, unknown>[] }).items[0]!.who =
      "Ali Hassan";
    (d.pages[0] as unknown as Record<string, unknown>).owner = "usr_leak000003";
    d.extra = "per_leak000004";
    // A page's search fields are picked by name too (review L4).
    d.pages[0]!.seo = {
      ...d.pages[0]!.seo,
      title: { en: "Home" },
      internalNote: "usr_leak000005",
    } as never;
    const json = JSON.stringify(publicSiteView(d));
    expect(json).not.toMatch(/leak|Ali Hassan|"extra"|"owner"|"note"|"who"|internalNote/);
    expect(publicSiteView(d).pages[0]!.seo).toEqual({ title: { en: "Home" } });
  });

  it("drops a hidden announcement", () => {
    const d = v2();
    d.announcement!.hidden = true;
    expect(publicSiteView(d).announcement).toBeNull();
  });

  it("carries a chosen type pairing and refuses one that isn't offered", () => {
    const d = v2();
    expect(publicSiteView(d).design).toEqual({
      preset: "bold",
      mode: "system",
      visitorThemeSwitch: true,
    });
    d.design.type = "modern";
    expect(siteSafetyProblems(d)).toEqual([]);
    expect(publicSiteView(d).design).toEqual({
      preset: "bold",
      mode: "system",
      type: "modern",
      visitorThemeSwitch: true,
    });
    (d.design as { type?: unknown }).type = "comic";
    expect(siteSafetyProblems(d)).toContain(
      "design.type: choose one of sport, clean, plain, modern",
    );
    expect(publicSiteView(d).design).toEqual({
      preset: "bold",
      mode: "system",
      visitorThemeSwitch: true,
    });
  });
});

describe("safePublicSiteView (re-checked on read, F4)", () => {
  it("drops only the parts that fail today's safety rules", () => {
    const d = v2();
    d.header.links.push({ label: { en: "Bad" }, href: "javascript:alert(1)" });
    (d.pages[0]!.sections[1] as unknown as { items: unknown }).items = "not a list";
    const r = safePublicSiteView(d)!;
    expect(r.view.header.links).toHaveLength(1);
    expect(r.view.pages[0]!.sections.map((s) => s.id)).not.toContain("nums");
    expect(r.view.pages[0]!.sections.map((s) => s.id)).toContain("hero");
    expect(r.dropped).toEqual(expect.arrayContaining(["header.links[1]", "section 0.1"]));
    expect(JSON.stringify(r.dropped)).not.toContain("javascript");
  });

  it("answers null for a document that is unusable as a whole", () => {
    expect(safePublicSiteView({ ...v2(), defaultLocale: "fr" as never })).toBeNull();
    expect(safePublicSiteView({ ...v2(), pages: [] })).toBeNull();
  });
});

describe("siteChanges (the Publish summary)", () => {
  it("lists every page and section as new on a first publish, and no setting", () => {
    const d = v2();
    const c = siteChanges(null, d);
    expect(c.pages.added).toEqual(["home", "secret"]);
    expect(c.sections.added).toEqual(d.pages[0]!.sections.map((s) => s.id));
    expect(c.pages.removed).toEqual([]);
    expect(c.settings).toEqual([]);
    expect(noSiteChanges(c)).toBe(false);
  });

  it("finds nothing when only key order differs", () => {
    const before = v2();
    const after = JSON.parse(JSON.stringify(before)) as SiteDocumentV2;
    const hero = after.pages[0]!.sections[0]!;
    after.pages[0]!.sections[0] = {
      layout: "split",
      ...hero,
      background: "pattern",
    } as typeof hero;
    after.design = { mode: "system", preset: "bold" };
    const c = siteChanges(before, after);
    expect(noSiteChanges(c)).toBe(true);
  });

  it("treats an undefined field as absent", () => {
    const before = v2();
    const after = v2();
    (after.pages[0]!.sections[0] as { eyebrow?: unknown }).eyebrow = undefined;
    expect(noSiteChanges(siteChanges(before, after))).toBe(true);
  });

  it("names added, removed and changed sections by id", () => {
    const before = v2();
    const after = v2();
    after.pages[0]!.sections = after.pages[0]!.sections.filter((s) => s.id !== "faq");
    after.pages[0]!.sections.push({ id: "about", kind: "text", body: { en: "Hello" } });
    after.pages[0]!.sections[0] = { ...after.pages[0]!.sections[0]!, hidden: true };
    const c = siteChanges(before, after);
    expect(c.sections).toEqual({ added: ["about"], removed: ["faq"], changed: ["hero"] });
    // The order of the home page changed too (a section left, one arrived).
    expect(c.pages.changed).toEqual(["home"]);
  });

  it("lists a reorder as a page change, not a section change", () => {
    const before = v2();
    const after = v2();
    const [a, b, ...rest] = after.pages[0]!.sections;
    after.pages[0]!.sections = [b!, a!, ...rest];
    const c = siteChanges(before, after);
    expect(c.pages.changed).toEqual(["home"]);
    expect(c.sections.changed).toEqual([]);
  });

  it("keys a section across pages: moving it is a change, never a remove and an add", () => {
    const before = v2();
    const after = v2();
    const faq = after.pages[0]!.sections.find((s) => s.id === "faq")!;
    after.pages[0]!.sections = after.pages[0]!.sections.filter((s) => s.id !== "faq");
    after.pages[1]!.sections.push(faq);
    const c = siteChanges(before, after);
    expect(c.sections).toEqual({ added: [], removed: [], changed: ["faq"] });
    expect(c.pages.changed).toEqual(["home", "secret"]);
  });

  it("does not list a page whose sections only changed inside", () => {
    const before = v2();
    const after = v2();
    const hero = after.pages[0]!.sections[0] as SiteHeroSectionV2;
    after.pages[0]!.sections[0] = { ...hero, title: { en: "New words" } };
    const c = siteChanges(before, after);
    expect(c.pages.changed).toEqual([]);
    expect(c.sections.changed).toEqual(["hero"]);
  });

  it("names pages added, removed and renamed", () => {
    const before = v2();
    const after = v2();
    after.pages = after.pages.filter((p) => p.id !== "secret");
    after.pages[0]!.title = { en: "Welcome" };
    after.pages.push({ id: "about", path: "/about", title: { en: "About" }, sections: [] });
    const c = siteChanges(before, after);
    expect(c.pages).toEqual({ added: ["about"], removed: ["secret"], changed: ["home"] });
  });

  it("lists the site-wide settings that changed, in a fixed order", () => {
    const before = v2();
    const after = v2();
    after.seo = { title: { en: "Falcons" } };
    after.design = { preset: "night", mode: "dark" };
    after.announcement = null;
    after.locales = ["en"];
    const c = siteChanges(before, after);
    expect(c.settings).toEqual(["locales", "design", "announcement", "seo"]);
    expect(c.pages.changed).toEqual([]);
  });
});

describe("Search Console code (SEO-T11)", () => {
  const CODE = "aB3_-xYz0123456789AbCdEfGhIjKlMnOpQrStUvWx";

  it("reads the code, or the code inside the tag Search Console shows", () => {
    expect(searchConsoleToken(CODE)).toBe(CODE);
    expect(searchConsoleToken(`  ${CODE}  `)).toBe(CODE);
    expect(searchConsoleToken(`<meta name="google-site-verification" content="${CODE}" />`)).toBe(
      CODE,
    );
    expect(searchConsoleToken(`<meta content='${CODE}' name='google-site-verification'>`)).toBe(
      CODE,
    );
  });

  it("refuses anything that is not a code", () => {
    for (const raw of [
      "",
      null,
      undefined,
      "short",
      `${CODE}"><script>`,
      `<meta name="msvalidate.01" content="${CODE}">`,
      "has space inside the code",
      "x".repeat(129),
    ])
      expect(searchConsoleToken(raw), String(raw)).toBeNull();
  });

  it("a site with a code passes; a bad code is named on save and on publish", () => {
    const d = v2();
    d.seo = { ...d.seo, googleVerification: CODE };
    expect(siteSafetyProblems(d)).toEqual([]);
    expect(sitePublishProblems(d)).toEqual([]);
    d.seo.googleVerification = `${CODE}"><script>`;
    expect(siteSafetyProblems(d).some((p) => p.startsWith("seo.googleVerification: "))).toBe(true);
    const v1 = emptySite("Falcons");
    v1.seo = { googleVerification: "not a code" };
    expect(validateSite(v1)).toContain(
      "seo.googleVerification: paste the code Google Search Console gives",
    );
  });

  it("the public view carries the site's code, never a page's", () => {
    const d = v2();
    d.seo = { ...d.seo, googleVerification: CODE };
    d.pages[0]!.seo = { ...d.pages[0]!.seo, googleVerification: CODE };
    const pub = publicSiteView(d);
    expect(pub.seo.googleVerification).toBe(CODE);
    expect(pub.pages[0]!.seo?.googleVerification).toBeUndefined();
  });
});
