import { describe, expect, it } from "vitest";

import type { SiteDocument } from "../site";
import {
  SITE_SEARCH_LIMITS,
  cleanSearchQuery,
  foldSearchText,
  isSiteSearchResult,
  searchLocale,
  searchSite,
  searchSnippet,
  searchTerms,
  type SiteSearchDocument,
} from "../site-search";
import type { PublicSiteDocument } from "../site-v2";

const classic: SiteDocument = {
  defaultLocale: "en",
  menus: { header: [], footer: [] },
  pages: [
    {
      path: "/",
      title: { en: "Falcons Academy", ar: "أكاديمية الصقور" },
      sections: [
        { kind: "hero", title: { en: "Train with the Falcons" } },
        {
          kind: "contact",
          title: { en: "Contact" },
          email: "coach.private@falcons.test",
          phone: "+971500000000",
          address: { en: "12 Swimming Street" },
        },
      ],
      seo: { description: { en: "Football and swimming for ages 5 to 16." } },
    },
    {
      path: "/swimming",
      title: { en: "Swimming", ar: "السباحة" },
      sections: [
        {
          kind: "text",
          title: { en: "Learn to swim" },
          body: { en: "Small groups in a heated pool, every weekday after school." },
        },
        {
          kind: "features",
          items: [{ title: { en: "Lifeguards" }, body: { en: "Two on deck at every session." } }],
        },
      ],
    },
    {
      path: "/football",
      title: { en: "Football" },
      sections: [
        {
          kind: "events",
          items: [
            {
              type: "trial",
              title: { en: "Free trial day" },
              startsAt: "2026-12-01T16:00",
              endsAt: "2026-12-01T17:00",
              venue: { en: "Al Wasl pitch" },
              address: { en: "Hidden road 4" },
            },
          ],
        },
      ],
    },
  ],
  seo: {},
};

const redesigned: PublicSiteDocument = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home", ar: "الرئيسية" },
      sections: [
        { id: "hero", kind: "hero", title: { en: "Welcome", ar: "مرحباً بكم" } },
        {
          id: "faq",
          kind: "faq",
          title: { en: "Questions" },
          items: [
            {
              question: { en: "Do you run holiday camps?", ar: "هل تنظمون مخيمات صيفية؟" },
              answer: { en: "Yes, every school holiday.", ar: "نعم، في كل عطلة مدرسية." },
            },
          ],
        },
        {
          id: "quotes",
          kind: "quotes",
          items: [{ quote: { en: "My son loves the camps" }, role: { en: "Parent of Omar" } }],
        },
      ],
    },
  ],
  seo: {},
};

describe("folding", () => {
  it("ignores case, accents, Arabic vowel marks and letter forms, and Russian ё", () => {
    expect(foldSearchText("  Café  ÉLITE ")).toBe("cafe elite");
    expect(foldSearchText("أَكَادِيمِيَّة")).toBe(foldSearchText("اكاديميه"));
    expect(foldSearchText("إعلان")).toBe("اعلان");
    expect(foldSearchText("مـــرحبا")).toBe("مرحبا");
    expect(foldSearchText("Ёлка")).toBe("елка");
    // й stays a letter of its own
    expect(foldSearchText("Йога")).toBe("йога");
  });

  it("reads at most the limit of the query and needs two letters", () => {
    expect(cleanSearchQuery(`  ${"a".repeat(300)} `)).toHaveLength(SITE_SEARCH_LIMITS.query);
    expect(cleanSearchQuery(null)).toBe("");
    expect(searchTerms("a")).toEqual([]);
    expect(searchTerms(" !! ")).toEqual([]);
    expect(searchTerms("Swim swim POOL")).toEqual(["swim", "pool"]);
    expect(searchTerms("one two three four five six seven eight nine ten")).toHaveLength(
      SITE_SEARCH_LIMITS.terms,
    );
  });
});

describe("searchSite", () => {
  it("finds the published pages that hold every word, title matches first", () => {
    const r = searchSite(classic, "swimming", "en");
    expect(r.hits.map((h) => h.path)).toEqual(["/swimming", "/"]);
    expect(r.total).toBe(2);
    expect(r.hits[0]).toMatchObject({ path: "/swimming", title: "Swimming" });
    expect(searchSite(classic, "heated pool", "en").hits.map((h) => h.path)).toEqual(["/swimming"]);
    // every word must be on the page
    expect(searchSite(classic, "pool football", "en").hits).toEqual([]);
  });

  it("reads list items and event names, and extracts around the match", () => {
    expect(searchSite(classic, "lifeguards", "en").hits[0]?.path).toBe("/swimming");
    const trial = searchSite(classic, "trial day", "en").hits[0];
    expect(trial).toMatchObject({ path: "/football", snippet: "Free trial day" });
  });

  it("never reads contact details, quotes or anything personal", () => {
    expect(searchSite(classic, "coach.private", "en").hits).toEqual([]);
    expect(searchSite(classic, "971500000000", "en").hits).toEqual([]);
    expect(searchSite(classic, "Swimming Street", "en").hits.map((h) => h.path)).toEqual([]);
    expect(searchSite(redesigned, "Omar", "en").hits).toEqual([]);
    expect(searchSite(redesigned, "loves", "en").hits).toEqual([]);
    for (const hit of searchSite(classic, "swimming", "en").hits) {
      expect(hit.snippet).not.toContain("@");
      expect(Object.keys(hit).sort()).toEqual(["path", "snippet", "title"]);
    }
  });

  it("reads the visited language, and the default one where a page lacks it", () => {
    const ar = searchSite(redesigned, "مخيمات", "ar");
    expect(ar).toMatchObject({ locale: "ar", total: 1 });
    expect(ar.hits[0]).toMatchObject({ path: "/", title: "الرئيسية" });
    // a word only the English text has is still found from Arabic on a classic page with no Arabic
    expect(searchSite(classic, "lifeguards", "ar").hits[0]?.title).toBe("السباحة");
  });

  it("falls back to the default language when the site doesn't serve the asked one", () => {
    const doc: SiteSearchDocument = redesigned;
    expect(searchLocale(doc, "ru")).toBe("en");
    expect(searchLocale(doc, "ar")).toBe("ar");
    expect(searchLocale(doc, null)).toBe("en");
    expect(searchSite(redesigned, "camps", "ru").locale).toBe("en");
  });

  it("answers nothing for an empty or one-letter query, and caps the results", () => {
    expect(searchSite(classic, "", "en")).toEqual({ query: "", locale: "en", hits: [], total: 0 });
    expect(searchSite(classic, "s", "en").hits).toEqual([]);
    const many: SiteSearchDocument = {
      defaultLocale: "en",
      pages: Array.from({ length: 30 }, (_, i) => ({
        path: `/p${i}`,
        title: { en: `Page ${i} football` },
        sections: [],
      })),
    };
    const r = searchSite(many, "football", "en");
    expect(r.total).toBe(30);
    expect(r.hits).toHaveLength(SITE_SEARCH_LIMITS.results);
    // ties keep the document's order
    expect(r.hits[0]?.path).toBe("/p0");
  });

  it("skips hidden sections, hidden pages and pages listed twice", () => {
    const doc: SiteSearchDocument = {
      defaultLocale: "en",
      pages: [
        {
          path: "/a",
          title: { en: "A" },
          sections: [{ kind: "text", hidden: true, body: { en: "secret word" } }],
        },
        {
          path: "/off",
          title: { en: "Taken off" },
          hidden: true,
          sections: [{ kind: "text", body: { en: "retired marmalade" } }],
        },
        { path: "/b", title: { en: "Word" }, sections: [] },
        { path: "/b", title: { en: "Word again" }, sections: [] },
      ],
    };
    expect(searchSite(doc, "secret", "en").hits).toEqual([]);
    expect(searchSite(doc, "marmalade", "en").total).toBe(0);
    expect(searchSite(doc, "word", "en").hits.map((h) => h.title)).toEqual(["Word"]);
  });
});

describe("searchSnippet", () => {
  it("keeps a short text whole and cuts a long one around the match at word edges", () => {
    expect(searchSnippet("Short text", ["text"])).toBe("Short text");
    const long = `${"Lorem ipsum dolor sit amet. ".repeat(10)}The heated pool is open. ${"More words here. ".repeat(10)}`;
    const s = searchSnippet(long, ["heated"]);
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
    expect(s).toContain("heated pool");
    expect([...s].length).toBeLessThanOrEqual(SITE_SEARCH_LIMITS.snippet + 2);
  });
});

describe("isSiteSearchResult", () => {
  it("accepts what the endpoint answers and refuses anything else", () => {
    expect(isSiteSearchResult(searchSite(classic, "swimming", "en"))).toBe(true);
    expect(isSiteSearchResult({ query: "", locale: "en", hits: [], total: 0 })).toBe(true);
    expect(isSiteSearchResult(null)).toBe(false);
    expect(isSiteSearchResult("x")).toBe(false);
    expect(isSiteSearchResult({ query: "a", locale: "xx", hits: [], total: 0 })).toBe(false);
    expect(isSiteSearchResult({ query: "a", locale: "en", hits: [], total: -1 })).toBe(false);
    expect(isSiteSearchResult({ query: "a", locale: "en", hits: [{ path: "/" }], total: 1 })).toBe(
      false,
    );
    expect(isSiteSearchResult({ query: "a", locale: "en", total: 0 })).toBe(false);
  });
});
