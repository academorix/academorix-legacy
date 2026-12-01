import { describe, expect, it } from "vitest";

import { SITE_PICTOGRAMS, emptySite, isSitePictogram, validateSite } from "../site";
import {
  publicSiteView,
  sitePublishProblems,
  siteSafetyProblems,
  type SiteDocumentV2,
  type SiteFeaturesSectionV2,
} from "../site-v2";

/*
 * A feature item's optional pictogram (canvas SiteSectionsText "Features, with pictograms",
 * SiteAbout): a name of the brand pictogram set, checked on save and on publish, and public only
 * as such a name. apps/sites/renderer' tests pin `SITE_PICTOGRAMS` to the brand set itself.
 */

const features = (icon: unknown): SiteFeaturesSectionV2 => ({
  id: "why",
  kind: "features",
  title: { en: "Why families choose us" },
  items: [
    { title: { en: "Small groups" }, body: { en: "One coach to ten." }, icon: icon as never },
    { title: { en: "After school" }, body: { en: "From 16:00 on weekdays." } },
  ],
});

const doc = (icon: unknown): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections: [features(icon)] }],
  seo: {},
});

describe("feature pictograms", () => {
  it("names the brand set without the Academorix mark", () => {
    expect(SITE_PICTOGRAMS).toContain("programme-team");
    expect(SITE_PICTOGRAMS).toContain("schedule");
    expect(SITE_PICTOGRAMS).not.toContain("symbol" as never);
    expect(new Set(SITE_PICTOGRAMS).size).toBe(SITE_PICTOGRAMS.length);
    expect(isSitePictogram("coach")).toBe(true);
    expect(isSitePictogram("symbol")).toBe(false);
    expect(isSitePictogram("ui-home")).toBe(false);
    expect(isSitePictogram(7)).toBe(false);
  });

  it("an item with a pictogram of the set, or none, passes both checks", () => {
    for (const icon of ["coach", undefined, null]) {
      expect(siteSafetyProblems(doc(icon))).toEqual([]);
      expect(sitePublishProblems(doc(icon))).toEqual([]);
    }
  });

  it("anything else is refused on save, for v2 and v1 documents alike", () => {
    for (const icon of ["symbol", "https://cdn.example/icon.svg", "<svg/>", 3, { d: "M0 0" }]) {
      expect(siteSafetyProblems(doc(icon))).toContain(
        "pages[0].sections[0].items[0].icon: choose a pictogram from the list",
      );
    }
    const v1 = emptySite("Falcons");
    v1.pages[0]!.sections = [
      {
        kind: "features",
        items: [{ title: { en: "Small groups" }, body: {}, icon: "venue-x" as never }],
      },
    ];
    expect(
      validateSite(v1).some((p) => p.endsWith(".icon: choose a pictogram from the list")),
    ).toBe(true);
  });

  it("leaves the API with the item, and only as a name of the set", () => {
    const view = publicSiteView(doc("schedule"));
    const items = (view.pages[0]!.sections[0] as SiteFeaturesSectionV2).items;
    expect(items[0]).toEqual({
      title: { en: "Small groups" },
      body: { en: "One coach to ten." },
      icon: "schedule",
    });
    expect(items[1]).not.toHaveProperty("icon");
    // A stored value that is not a name of the set (written before the check) never leaves.
    const stale = publicSiteView(doc("not-a-pictogram"));
    expect((stale.pages[0]!.sections[0] as SiteFeaturesSectionV2).items[0]).not.toHaveProperty(
      "icon",
    );
  });
});
