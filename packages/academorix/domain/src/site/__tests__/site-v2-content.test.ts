import { describe, expect, it } from "vitest";

import { emptySite } from "../site";
import type { SiteImage } from "../site-image";
import {
  SITE_V2_LIMITS,
  publicSiteView,
  isShareImagePicture,
  safePublicSiteView,
  siteImagesOf,
  siteShareImageKeys,
  sitePublishProblems,
  siteSafetyProblems,
  upgradeSite,
  type PublicGallerySection,
  type PublicHeroSection,
  type PublicQuotesSection,
  type PublicTextSection,
  type SiteCoachesSection,
  type SiteDocumentV2,
  type SiteGallerySection,
  type SiteHeroSectionV2,
  type SiteImageLookup,
  type SiteQuotesSection,
  type SiteSectionV2,
  type SiteTextSectionV2,
} from "../site-v2";

/*
 * The sites revamp's content (content contract §2 document fields, §3 reviews, §4 coaches): the
 * new section kinds and pictures are checked on save (safety) and on publish (complete), and the
 * public projection is a whitelist that never carries who is in a picture, who recorded a
 * review's permission, or which staff member a coach card is.
 */

const KEY = (n: number) => `img_${String(n).padStart(10, "0")}`;

const picture = (n: number, over: Partial<SiteImage> = {}): SiteImage => ({
  key: KEY(n),
  alt: { en: `Under 10s practising passing, picture ${n}` },
  people: "none",
  ...over,
});

const permission = { recordedBy: "usr_0193abcdef", recordedAt: "2026-11-14T10:00:00.000Z" };

const sections = (): SiteSectionV2[] => [
  {
    id: "hero",
    kind: "hero",
    title: { en: "Train like a falcon" },
    background: "photo",
    image: picture(1, {
      people: "athletes",
      athletes: ["ath_0193abcdef"],
      focal: { x: 0.4, y: 0.3 },
    }),
  },
  {
    id: "about",
    kind: "text",
    title: { en: "About us" },
    body: { en: "We coach." },
    image: picture(2, { people: "staff" }),
    imageSide: "end",
  },
  {
    id: "photos",
    kind: "gallery",
    title: { en: "Our week" },
    intro: { en: "Pictures from training" },
    items: [picture(3), picture(4, { people: "athletes", athletes: ["ath_0193abcdeg"] })],
  },
  {
    id: "reviews",
    kind: "quotes",
    title: { en: "What parents say" },
    items: [
      {
        quote: { en: "Our son looks forward to every session." },
        role: { en: "Parent of a U10 player" },
        permission,
      },
    ],
  },
  {
    id: "team",
    kind: "coaches",
    title: { en: "Our coaches" },
    intro: { en: "Licensed and first-aid trained" },
    items: [
      {
        ref: "stf_0193abcdef",
        label: { en: "Karim" },
        description: { en: "Head football coach" },
      },
    ],
  },
];

const doc = (list: SiteSectionV2[] = sections()): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections: list }],
  seo: {},
});

/** Edit one section of a fresh document. */
function edit<S extends SiteSectionV2>(id: string, f: (s: S) => void): SiteDocumentV2 {
  const d = doc();
  f(d.pages[0]!.sections.find((s) => s.id === id) as S);
  return d;
}

const sized: SiteImageLookup = () => ({ width: 1600, height: 900 });

describe("new section kinds: checks", () => {
  it("a complete document with pictures, reviews and coaches passes both checks", () => {
    expect(siteSafetyProblems(doc())).toEqual([]);
    expect(sitePublishProblems(doc())).toEqual([]);
  });

  it("a photo hero needs its picture to publish; half-typed work still saves", () => {
    const d = edit<SiteHeroSectionV2>("hero", (s) => {
      s.image = null;
    });
    expect(siteSafetyProblems(d)).toEqual([]);
    expect(sitePublishProblems(d)).toContain("pages[0].sections[0].image: add a picture");
    // Any other background needs none.
    const brand = edit<SiteHeroSectionV2>("hero", (s) => {
      s.background = "brand";
      s.image = null;
    });
    expect(sitePublishProblems(brand)).toEqual([]);
  });

  it("who is in a picture is declared on every save: athletes must all be tagged", () => {
    const at = "pages[0].sections[2].items[1]";
    const untagged = edit<SiteGallerySection>("photos", (s) => {
      s.items[1] = picture(4, { people: "athletes" });
    });
    expect(siteSafetyProblems(untagged)).toEqual([
      `${at}.athletes: tag every athlete in the picture`,
    ]);
    const empty = edit<SiteGallerySection>("photos", (s) => {
      s.items[1] = picture(4, { people: "athletes", athletes: [] });
    });
    expect(siteSafetyProblems(empty)).toEqual([`${at}.athletes: tag every athlete in the picture`]);
    const undeclared = edit<SiteGallerySection>("photos", (s) => {
      delete (s.items[1] as Partial<SiteImage>).people;
    });
    expect(siteSafetyProblems(undeclared).join()).toMatch(/people: say who is in the picture/);
    const tagsOnStaff = edit<SiteGallerySection>("photos", (s) => {
      s.items[1] = picture(4, { people: "staff", athletes: ["ath_0193abcdef"] });
    });
    expect(siteSafetyProblems(tagsOnStaff)).toEqual([
      `${at}.athletes: only a picture of athletes tags anyone`,
    ]);
    for (const tags of [["usr_0193abcdef"], ["ath_0193abcdef", "ath_0193abcdef"], [42]]) {
      const bad = edit<SiteGallerySection>("photos", (s) => {
        s.items[1] = picture(4, { people: "athletes", athletes: tags as string[] });
      });
      expect(siteSafetyProblems(bad).join(), JSON.stringify(tags)).toMatch(
        /athletes: (not an athlete|tagged twice)/,
      );
    }
    const many = edit<SiteGallerySection>("photos", (s) => {
      s.items[1] = picture(4, {
        people: "athletes",
        athletes: Array.from({ length: 41 }, (_, i) => `ath_0193abc${String(i).padStart(3, "0")}`),
      });
    });
    expect(siteSafetyProblems(many)).toEqual([`${at}.athletes: at most 40`]);
  });

  it("a picture's key, focus and description are checked", () => {
    for (const key of ["stf_0193abcdefgh", "img_short", "https://cdn.example/x.jpg", "", 7]) {
      const d = edit<SiteTextSectionV2>("about", (s) => {
        s.image = picture(2, { key: key as string });
      });
      expect(siteSafetyProblems(d), String(key)).toEqual([
        "pages[0].sections[1].image.key: not a picture of this website",
      ]);
    }
    for (const focal of [{ x: 1.2, y: 0 }, { x: -0.1, y: 0.5 }, { x: "0.5", y: 0.5 }, null]) {
      const d = edit<SiteTextSectionV2>("about", (s) => {
        s.image = picture(2, { focal: focal as never });
      });
      expect(siteSafetyProblems(d), JSON.stringify(focal)).toEqual([
        "pages[0].sections[1].image.focal: x and y between 0 and 1",
      ]);
    }
    const noAlt = edit<SiteTextSectionV2>("about", (s) => {
      s.image = picture(2, { alt: {} });
    });
    expect(siteSafetyProblems(noAlt)).toEqual([]);
    expect(sitePublishProblems(noAlt)).toEqual(["pages[0].sections[1].image.alt: write it in en"]);
    const longAlt = edit<SiteTextSectionV2>("about", (s) => {
      s.image = picture(2, { alt: { en: "x".repeat(SITE_V2_LIMITS.imageAlt + 1) } });
    });
    expect(siteSafetyProblems(longAlt)).toEqual([
      `pages[0].sections[1].image.alt: longer than ${SITE_V2_LIMITS.imageAlt} characters`,
    ]);
    const side = edit<SiteTextSectionV2>("about", (s) => {
      s.imageSide = "left" as never;
    });
    expect(siteSafetyProblems(side)).toEqual([
      "pages[0].sections[1].imageSide: choose one of start, end",
    ]);
  });

  it("a gallery holds at most 24 pictures, each once, and needs one to publish", () => {
    const many = edit<SiteGallerySection>("photos", (s) => {
      s.items = Array.from({ length: 25 }, (_, i) => picture(10 + i));
    });
    expect(siteSafetyProblems(many)).toEqual(["pages[0].sections[2].items: at most 24"]);
    const twice = edit<SiteGallerySection>("photos", (s) => {
      s.items = [picture(3), picture(3)];
    });
    expect(siteSafetyProblems(twice)).toEqual(["pages[0].sections[2].items[1]: shown twice"]);
    const none = edit<SiteGallerySection>("photos", (s) => {
      s.items = [];
    });
    expect(siteSafetyProblems(none)).toEqual([]);
    expect(sitePublishProblems(none)).toEqual(["pages[0].sections[2].items: add an item"]);
  });

  it("reviews: limits, and never published without the guardian's permission", () => {
    const at = "pages[0].sections[3].items[0]";
    const long = edit<SiteQuotesSection>("reviews", (s) => {
      s.items[0]!.quote = { en: "x".repeat(401) };
      s.items[0]!.role = { en: "y".repeat(81) };
    });
    expect(siteSafetyProblems(long)).toEqual([
      `${at}.quote: longer than 400 characters`,
      `${at}.role: longer than 80 characters`,
    ]);
    const many = edit<SiteQuotesSection>("reviews", (s) => {
      s.items = Array.from({ length: 13 }, () => ({ ...s.items[0]! }));
    });
    expect(siteSafetyProblems(many)).toEqual(["pages[0].sections[3].items: at most 12"]);
    const unconfirmed = edit<SiteQuotesSection>("reviews", (s) => {
      delete (s.items[0] as { permission?: unknown }).permission;
    });
    expect(siteSafetyProblems(unconfirmed)).toEqual([]);
    expect(sitePublishProblems(unconfirmed)).toEqual([
      `${at}.permission: confirm you have permission to show it`,
    ]);
    for (const p of [
      { recordedBy: "Ali Hassan", recordedAt: permission.recordedAt },
      { recordedBy: permission.recordedBy, recordedAt: "yesterday" },
      { recordedBy: permission.recordedBy },
      "yes",
    ]) {
      const bad = edit<SiteQuotesSection>("reviews", (s) => {
        s.items[0]!.permission = p as never;
      });
      expect(siteSafetyProblems(bad), JSON.stringify(p)).toEqual([
        `${at}.permission: not a recorded permission`,
      ]);
    }
    const noRole = edit<SiteQuotesSection>("reviews", (s) => {
      s.items[0]!.role = {};
    });
    expect(sitePublishProblems(noRole)).toEqual([`${at}.role: write it in en`]);
  });

  it("coaches choose staff members only, each once, at most 24", () => {
    const at = "pages[0].sections[4]";
    const bad = edit<SiteCoachesSection>("team", (s) => {
      s.items.push(
        { ref: "tea_0193abcdef", label: { en: "a team is not a coach" } },
        { ref: "stf_0193abcdef", label: { en: "twice" } },
      );
    });
    expect(siteSafetyProblems(bad)).toEqual([
      `${at}.items[1]: not a record`,
      `${at}.items[2]: chosen twice`,
    ]);
    const many = edit<SiteCoachesSection>("team", (s) => {
      s.items = Array.from({ length: 25 }, (_, i) => ({
        ref: `stf_0193abc${String(i).padStart(3, "0")}`,
        label: { en: `Coach ${i}` },
      }));
    });
    expect(siteSafetyProblems(many)).toEqual([`${at}.items: at most 24`]);
    const empty = edit<SiteCoachesSection>("team", (s) => {
      s.items = [];
    });
    expect(sitePublishProblems(empty)).toEqual([`${at}.items: add an item`]);
  });

  it("v1 documents upgrade exactly as before: no new kind, no picture, the old backgrounds", () => {
    const v2 = upgradeSite(emptySite("Falcons"));
    expect(v2.pages[0]!.sections).toEqual([{ id: "p0s0", kind: "hero", title: { en: "Falcons" } }]);
    expect(siteImagesOf(v2)).toEqual([]);
    expect(sitePublishProblems(v2)).toEqual([]);
  });
});

describe("new section kinds: the public projection", () => {
  const byId = (d: ReturnType<typeof publicSiteView>, id: string) =>
    d.pages[0]!.sections.find((s) => s.id === id);

  it("no lookup, no picture: nothing about a picture is public until the service vouches for it", () => {
    const pub = publicSiteView(doc());
    expect((byId(pub, "hero") as PublicHeroSection).image).toBeNull();
    expect((byId(pub, "about") as PublicTextSection).image).toBeUndefined();
    expect((byId(pub, "photos") as PublicGallerySection).items).toEqual([]);
  });

  it("a picture leaves as key, description, size and focus only: never who is in it", () => {
    const pub = publicSiteView(doc(), sized);
    const hero = byId(pub, "hero") as PublicHeroSection;
    expect(hero.image).toEqual({
      key: KEY(1),
      alt: { en: "Under 10s practising passing, picture 1" },
      width: 1600,
      height: 900,
      focal: { x: 0.4, y: 0.3 },
    });
    expect((byId(pub, "about") as PublicTextSection).image).toEqual({
      key: KEY(2),
      alt: { en: "Under 10s practising passing, picture 2" },
      width: 1600,
      height: 900,
    });
    expect((byId(pub, "about") as PublicTextSection).imageSide).toBe("end");
    expect((byId(pub, "photos") as PublicGallerySection).items.map((i) => i.key)).toEqual([
      KEY(3),
      KEY(4),
    ]);
    const json = JSON.stringify(pub);
    expect(json).not.toMatch(/ath_|"people"|"athletes"|usr_|stf_|recorded|Karim|Head football/);
  });

  it("the lookup decides per picture: a picture of athletes without consent is dropped", () => {
    const consent: SiteImageLookup = (img) =>
      img.people === "athletes" && img.athletes?.includes("ath_0193abcdeg")
        ? null
        : { width: 960, height: 640 };
    const pub = publicSiteView(doc(), consent);
    expect((byId(pub, "photos") as PublicGallerySection).items.map((i) => i.key)).toEqual([KEY(3)]);
    expect((byId(pub, "hero") as PublicHeroSection).image?.key).toBe(KEY(1));
    // A lookup with a nonsense size counts as no.
    const broken = publicSiteView(doc(), () => ({ width: 0, height: Number.NaN }));
    expect((byId(broken, "photos") as PublicGallerySection).items).toEqual([]);
  });

  it("an untagged picture of athletes never leaves, whatever the lookup says", () => {
    const d = edit<SiteGallerySection>("photos", (s) => {
      s.items = [picture(5, { people: "athletes" })];
    });
    expect((byId(publicSiteView(d, sized), "photos") as PublicGallerySection).items).toEqual([]);
  });

  it("a hero picture leaves only with a photo background", () => {
    const d = edit<SiteHeroSectionV2>("hero", (s) => {
      s.background = "pattern";
    });
    expect(byId(publicSiteView(d, sized), "hero")).not.toHaveProperty("image");
  });

  it("keeps only whitelisted keys inside pictures and reviews", () => {
    const d = doc();
    const g = d.pages[0]!.sections[2] as SiteGallerySection;
    (g.items[0] as unknown as Record<string, unknown>).uploadedBy = "usr_leak000001";
    (g.items[0]!.focal as unknown as Record<string, unknown>) = { x: 0.5, y: 0.5, z: "leak" };
    const q = d.pages[0]!.sections[3] as SiteQuotesSection;
    (q.items[0] as unknown as Record<string, unknown>).childName = "Leak Child";
    const json = JSON.stringify(publicSiteView(d, sized));
    expect(json).not.toMatch(/leak|uploadedBy|childName/i);
  });

  it("reviews leave without the permission, and a review without one never leaves", () => {
    const d = edit<SiteQuotesSection>("reviews", (s) => {
      s.items.push({ quote: { en: "Unconfirmed" }, role: { en: "Parent" } } as never);
    });
    const quotes = byId(publicSiteView(d), "reviews") as PublicQuotesSection;
    expect(quotes.items).toEqual([
      {
        quote: { en: "Our son looks forward to every session." },
        role: { en: "Parent of a U10 player" },
      },
    ]);
  });

  it("coaches leave as the section's own words: the choice of staff stays behind", () => {
    expect(byId(publicSiteView(doc()), "team")).toEqual({
      id: "team",
      kind: "coaches",
      title: { en: "Our coaches" },
      intro: { en: "Licensed and first-aid trained" },
    });
  });

  it("re-checked on read: a section whose picture fails today's rules is dropped", () => {
    const d = edit<SiteGallerySection>("photos", (s) => {
      s.items[0] = picture(3, { people: "athletes" });
    });
    const r = safePublicSiteView(d, sized)!;
    expect(r.view.pages[0]!.sections.map((s) => s.id)).not.toContain("photos");
    expect(r.dropped).toEqual(["section 0.2"]);
    // The lookup reaches the projection.
    expect((r.view.pages[0]!.sections[0] as PublicHeroSection).image?.width).toBe(1600);
  });
});

describe("siteImagesOf", () => {
  it("lists every stored picture once, or only those a visitor could see", () => {
    const d = doc();
    (d.pages[0]!.sections[0] as SiteHeroSectionV2).background = "brand";
    d.pages[0]!.sections[1]!.hidden = true;
    (d.pages[0]!.sections[2] as SiteGallerySection).items.push(picture(3));
    expect(siteImagesOf(d).map((i) => i.key)).toEqual([KEY(1), KEY(2), KEY(3), KEY(4)]);
    expect(siteImagesOf(d, { shown: true }).map((i) => i.key)).toEqual([KEY(3), KEY(4)]);
  });
});

describe("the share image (seo.ogImageKey)", () => {
  const withShare = (site?: string | null, page?: string | null): SiteDocumentV2 => {
    const d = doc();
    d.seo = { ogImageKey: site, ogImage: "https://cdn.example/og.png" };
    if (page !== undefined) d.pages[0]!.seo = { ogImageKey: page };
    return d;
  };

  it("is a picture key of this website; anything else is refused on save", () => {
    expect(siteSafetyProblems(withShare(KEY(9), KEY(8)))).toEqual([]);
    expect(siteSafetyProblems(withShare("img_x"))).toContain(
      "seo.ogImageKey: not a picture of this website",
    );
    expect(siteSafetyProblems(withShare(KEY(9), "https://cdn.example/a.png"))).toContain(
      "pages[0].seo.ogImageKey: not a picture of this website",
    );
    // A coach's photo key is not a website picture either.
    expect(siteSafetyProblems(withShare("stf_0000000001"))).toContain(
      "seo.ogImageKey: not a picture of this website",
    );
    // Empty is fine, and the https address stays valid beside it.
    expect(siteSafetyProblems(withShare(null))).toEqual([]);
    expect(sitePublishProblems(withShare(KEY(9)))).toEqual([]);
  });

  it("lists the keys a document names, once, hidden pages only when asked", () => {
    const d = withShare(KEY(9), KEY(8));
    d.pages.push({
      id: "hid",
      path: "/hid",
      title: { en: "Hid" },
      hidden: true,
      sections: [],
      seo: { ogImageKey: KEY(7) },
    });
    d.pages.push({
      id: "dup",
      path: "/dup",
      title: { en: "Dup" },
      sections: [],
      seo: { ogImageKey: KEY(9) },
    });
    expect(siteShareImageKeys(d)).toEqual([KEY(9), KEY(8), KEY(7)]);
    expect(siteShareImageKeys(d, { shown: true })).toEqual([KEY(9), KEY(8)]);
    expect(siteShareImageKeys({ ...doc(), seo: {} })).toEqual([]);
  });

  it("reaches the public view only while the service vouches for the picture", () => {
    const d = withShare(KEY(9), KEY(8));
    const asked: object[] = [];
    const only9: SiteImageLookup = (img) => {
      asked.push(img);
      return img.key === KEY(9) ? { width: 1600, height: 900 } : null;
    };
    const v = publicSiteView(d, only9);
    expect(v.seo.ogImageKey).toBe(KEY(9));
    expect(v.pages[0]!.seo?.ogImageKey).toBeUndefined();
    // The https address stays as the fallback either way.
    expect(v.seo.ogImage).toBe("https://cdn.example/og.png");
    // The lookup knows which calls are share pictures (it can refuse athletes there).
    expect(asked.some((a) => isShareImagePicture(a))).toBe(true);
    // No lookup, no picture: fail closed.
    expect(publicSiteView(d).seo.ogImageKey).toBeUndefined();
    expect(publicSiteView(d).seo.ogImage).toBe("https://cdn.example/og.png");
  });

  it("keeps a removed picture from breaking the safe projection", () => {
    const r = safePublicSiteView(withShare(KEY(9)), () => null);
    expect(r?.view.seo.ogImageKey).toBeUndefined();
    expect(r?.dropped).toEqual([]);
  });
});
