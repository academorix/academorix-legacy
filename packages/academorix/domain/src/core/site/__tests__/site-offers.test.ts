import { describe, expect, it } from "vitest";

import {
  announcementState,
  isSiteOfferRef,
  publicSiteView,
  safePublicSiteView,
  sitePublishProblems,
  siteSafetyProblems,
  visitorThemeSwitchOn,
  SITE_V2_LIMITS,
  type SiteDocumentV2,
  type SiteFeesSection,
} from "../site-v2";

/*
 * Wave 3g: a fees section's offers and camps, the announcement bar's dates and offer link, and the
 * visitor's light / dark switch (canvases EditorSectionFees, EditorAnnouncementBar, SiteThemeSwitch).
 */

const DSC = "dsc_aaaaaa1111";
const DSC2 = "dsc_bbbbbb2222";
const PLN = "pln_aaaaaa1111";
const PRD = "prd_aaaaaa1111";

const fees = (extra: Partial<SiteFeesSection> = {}): SiteFeesSection => ({
  id: "fees",
  kind: "fees",
  title: { en: "Offers this term" },
  items: [{ ref: PLN, label: { en: "Monthly" } }],
  offers: [
    { ref: "sibling", label: { en: "Sibling offer" } },
    { ref: DSC, label: { en: "Early bird for the winter camp" } },
  ],
  camps: [{ ref: PRD, label: { en: "Winter camp" } }],
  ...extra,
});

const doc = (over: Partial<SiteDocumentV2> = {}): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [{ id: "hero", kind: "hero", title: { en: "Hello" } }, fees()],
    },
  ],
  seo: {},
  ...over,
});

const bar = (a: Partial<NonNullable<SiteDocumentV2["announcement"]>> = {}) =>
  doc({
    announcement: {
      text: { en: "Early bird: winter camp AED 540.00 until 30 November." },
      link: { label: { en: "See the offer" }, href: "/#fees" },
      ...a,
    },
  });

describe("offers in a fees section", () => {
  it("accepts the sibling rule, a discount and a camp", () => {
    expect(siteSafetyProblems(doc())).toEqual([]);
    expect(sitePublishProblems(doc())).toEqual([]);
  });

  it("refuses a record of another kind, a repeat and more than the limit", () => {
    const d = doc();
    const f = d.pages[0]!.sections[1] as SiteFeesSection;
    f.offers = [
      { ref: PLN, label: { en: "A plan" } },
      { ref: "sibling", label: { en: "One" } },
      { ref: "sibling", label: { en: "Again" } },
    ];
    f.camps = [{ ref: DSC, label: { en: "Not a camp" } }];
    const p = siteSafetyProblems(d);
    expect(p).toContain("pages[0].sections[1].offers[0]: not a record");
    expect(p).toContain("pages[0].sections[1].offers[2]: chosen twice");
    expect(p).toContain("pages[0].sections[1].camps[0]: not a record");
    f.offers = Array.from({ length: SITE_V2_LIMITS.offers + 1 }, (_, i) => ({
      ref: `dsc_zzzzz${100 + i}`,
      label: { en: `Offer ${i}` },
    }));
    expect(siteSafetyProblems(d)).toContain(
      `pages[0].sections[1].offers: at most ${SITE_V2_LIMITS.offers}`,
    );
  });

  it("needs the academy's words for each offer", () => {
    const d = doc();
    (d.pages[0]!.sections[1] as SiteFeesSection).offers = [{ ref: DSC, label: {} }];
    expect(sitePublishProblems(d).join("\n")).toMatch(/offers\[0\]\.label/);
  });

  it("never lets the choices leave the API", () => {
    const view = JSON.stringify(publicSiteView(doc()));
    expect(view).not.toMatch(/dsc_|prd_|pln_|sibling/);
    const f = publicSiteView(doc()).pages[0]!.sections[1] as unknown as Record<string, unknown>;
    expect(f.offers).toBeUndefined();
    expect(f.camps).toBeUndefined();
  });

  it("knows an offer ref", () => {
    expect(isSiteOfferRef("sibling")).toBe(true);
    expect(isSiteOfferRef(DSC)).toBe(true);
    expect(isSiteOfferRef(PLN)).toBe(false);
    expect(isSiteOfferRef(null)).toBe(false);
  });
});

describe("announcementState", () => {
  const start = "2026-11-16T05:00:00.000Z"; // Mon 16 Nov, 09:00 Dubai
  const end = "2026-11-30T19:59:00.000Z"; // Mon 30 Nov, 23:59 Dubai
  it("is scheduled, live, then ended", () => {
    expect(announcementState({ startsAt: start, endsAt: end }, "2026-11-15T10:00:00Z")).toBe(
      "scheduled",
    );
    expect(announcementState({ startsAt: start, endsAt: end }, start)).toBe("live");
    expect(announcementState({ startsAt: start, endsAt: end }, "2026-11-24T10:00:00Z")).toBe(
      "live",
    );
    expect(announcementState({ startsAt: start, endsAt: end }, end)).toBe("ended");
  });
  it("treats no date as open on that side, and nonsense as no date", () => {
    expect(announcementState({}, 0)).toBe("live");
    expect(announcementState({ startsAt: null, endsAt: end }, "2026-12-01T00:00:00Z")).toBe(
      "ended",
    );
    expect(announcementState({ startsAt: "soon", endsAt: "later" }, Date.now())).toBe("live");
  });
});

describe("the announcement bar's dates and offer", () => {
  const dates = { startsAt: "2026-11-16T05:00:00.000Z", endsAt: "2026-11-30T19:59:00.000Z" };

  it("accepts dates in order and an offer the fees section shows", () => {
    expect(siteSafetyProblems(bar({ ...dates, offerRef: DSC }))).toEqual([]);
  });

  it("refuses an end before the start, and a date that is not one", () => {
    expect(siteSafetyProblems(bar({ startsAt: dates.endsAt, endsAt: dates.startsAt }))).toContain(
      "announcement.endsAt: the end must be after the start",
    );
    expect(siteSafetyProblems(bar({ startsAt: "16 Nov" }))).toContain(
      "announcement.startsAt: not a date and time",
    );
    expect(siteSafetyProblems(bar({ endsAt: "2026-11-16T09:00" }))).toContain(
      "announcement.endsAt: not a date and time",
    );
  });

  it("refuses an offer the site does not show, or one that is not an offer", () => {
    expect(siteSafetyProblems(bar({ offerRef: DSC2 }))).toContain(
      "announcement.offerRef: choose an offer shown in Fees and offers",
    );
    expect(siteSafetyProblems(bar({ offerRef: PLN }))).toContain(
      "announcement.offerRef: not an offer",
    );
  });

  it("keeps the link words to 30 characters", () => {
    const long = { en: "x".repeat(SITE_V2_LIMITS.announcementLink + 1) };
    expect(siteSafetyProblems(bar({ link: { label: long, href: "/#fees" } }))).toContain(
      `announcement.link.label.en: at most ${SITE_V2_LIMITS.announcementLink} characters`,
    );
  });

  it("hides itself before the start and after the end", () => {
    const d = bar(dates);
    expect(publicSiteView(d, undefined, { now: "2026-11-15T10:00:00Z" }).announcement).toBeNull();
    const live = publicSiteView(d, undefined, { now: "2026-11-20T10:00:00Z" }).announcement;
    expect(live).toMatchObject({ startsAt: dates.startsAt, endsAt: dates.endsAt });
    expect(publicSiteView(d, undefined, { now: dates.endsAt }).announcement).toBeNull();
  });

  it("carries the offer's key only while the offer is on the site", () => {
    const d = bar({ offerRef: DSC });
    const now = "2026-11-20T10:00:00Z";
    const on = publicSiteView(d, undefined, { now, offers: new Map([[DSC, "k3y_abcdef"]]) });
    expect(on.announcement?.offer).toBe("k3y_abcdef");
    const ended = publicSiteView(d, undefined, { now, offers: new Map() });
    expect(ended.announcement).not.toBeNull();
    expect(ended.announcement?.offer).toBeUndefined();
    // No lookup, no key; and the internal ref never leaves.
    const none = publicSiteView(d, undefined, { now });
    expect(none.announcement?.offer).toBeUndefined();
    expect(JSON.stringify(on)).not.toMatch(/dsc_|offerRef/);
  });

  it("an unreadable stored date counts as no date, and the bar is dropped if it fails the checks", () => {
    const d = bar({ ...dates, endsAt: "junk" });
    const safe = safePublicSiteView(d);
    expect(safe?.dropped).toContain("announcement");
    expect(safe?.view.announcement).toBeNull();
  });
});

describe("the visitor's light and dark switch", () => {
  it("is on unless the academy turned it off", () => {
    expect(visitorThemeSwitchOn({})).toBe(true);
    expect(visitorThemeSwitchOn({ visitorThemeSwitch: true })).toBe(true);
    expect(visitorThemeSwitchOn({ visitorThemeSwitch: false })).toBe(false);
  });

  it("is carried to the public view as a yes or no", () => {
    expect(publicSiteView(doc()).design.visitorThemeSwitch).toBe(true);
    const off = doc({ design: { preset: "bold", mode: "system", visitorThemeSwitch: false } });
    expect(publicSiteView(off).design.visitorThemeSwitch).toBe(false);
  });

  it("must be a yes or no", () => {
    const d = doc({
      design: { preset: "bold", mode: "system", visitorThemeSwitch: "no" as never },
    });
    expect(siteSafetyProblems(d)).toContain("design.visitorThemeSwitch: must be yes or no");
  });
});
