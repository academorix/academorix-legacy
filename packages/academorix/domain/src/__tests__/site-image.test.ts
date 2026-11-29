import { describe, expect, it } from "vitest";

import {
  SITE_IMAGE_AVATAR_WIDTH,
  SITE_IMAGE_CONTENT_WIDTHS,
  SITE_IMAGE_MAX_ATHLETES,
  SITE_IMAGE_WIDTHS,
  isSiteImageKey,
  isSiteImageWidth,
  siteImageAthleteConsent,
  siteImageDeclarationProblems,
  siteImageDeclarations,
  siteImageVisible,
  strictestDeclaration,
} from "../site-image";

/*
 * Website pictures (content contract §2): who is in a picture is the editor's declaration, a
 * picture of athletes is public only while every tagged athlete has photo consent (people's answer
 * AND an explicit Consent Centre yes), and every place a key is declared counts (the strictest).
 */

const yes = { photoConsent: true, status: "active", consentCentrePhoto: true };

describe("siteImageAthleteConsent", () => {
  it("needs people's yes and an explicit Consent Centre yes", () => {
    expect(siteImageAthleteConsent(yes)).toBe(true);
    expect(siteImageAthleteConsent({ ...yes, photoConsent: false })).toBe(false);
    expect(siteImageAthleteConsent({ ...yes, consentCentrePhoto: false })).toBe(false);
  });

  it("treats no decision, an unknown or an archived athlete as no", () => {
    expect(siteImageAthleteConsent({ ...yes, consentCentrePhoto: null })).toBe(false);
    expect(siteImageAthleteConsent(undefined)).toBe(false);
    expect(siteImageAthleteConsent(null)).toBe(false);
    expect(siteImageAthleteConsent({ ...yes, status: "archived" })).toBe(false);
  });
});

describe("siteImageVisible", () => {
  const ok = new Set(["ath_aaaaaa01", "ath_aaaaaa02"]);
  const consents = (id: string) => ok.has(id);

  it("shows a picture of nobody or of staff", () => {
    expect(siteImageVisible({ people: "none", athletes: [] }, consents)).toBe(true);
    expect(siteImageVisible({ people: "staff", athletes: [] }, consents)).toBe(true);
  });

  it("shows a picture of athletes only while every tagged athlete consents", () => {
    expect(
      siteImageVisible(
        { people: "athletes", athletes: ["ath_aaaaaa01", "ath_aaaaaa02"] },
        consents,
      ),
    ).toBe(true);
    // One athlete without consent hides the whole picture.
    expect(
      siteImageVisible(
        { people: "athletes", athletes: ["ath_aaaaaa01", "ath_bbbbbb03"] },
        consents,
      ),
    ).toBe(false);
  });

  it("never shows untagged children, a bad tag or a mixed declaration", () => {
    expect(siteImageVisible({ people: "athletes", athletes: [] }, consents)).toBe(false);
    expect(siteImageVisible({ people: "athletes", athletes: ["per_aaaaaa01"] }, () => true)).toBe(
      false,
    );
    expect(siteImageVisible({ people: "none", athletes: ["ath_aaaaaa01"] }, consents)).toBe(false);
    expect(siteImageVisible(null, consents)).toBe(false);
    expect(siteImageVisible({ people: "unknown" as never, athletes: [] }, () => true)).toBe(false);
  });

  it("refuses more tags than a picture may carry", () => {
    const many = Array.from(
      { length: SITE_IMAGE_MAX_ATHLETES + 1 },
      (_, i) => `ath_${String(i).padStart(8, "0")}`,
    );
    expect(siteImageVisible({ people: "athletes", athletes: many }, () => true)).toBe(false);
  });
});

describe("siteImageDeclarations", () => {
  it("collects every picture of a document, whatever its shape, with the strictest declaration", () => {
    const doc = {
      pages: [
        {
          sections: [
            { kind: "hero", image: { key: "img_0000000001", alt: {}, people: "none" } },
            {
              kind: "gallery",
              items: [
                { key: "img_0000000002", alt: {}, people: "athletes", athletes: ["ath_aaaaaa01"] },
                { key: "img_0000000001", alt: {}, people: "staff" },
              ],
            },
          ],
        },
        {
          hidden: true,
          sections: [
            {
              kind: "text",
              image: {
                key: "img_0000000002",
                alt: {},
                people: "athletes",
                athletes: ["ath_aaaaaa02"],
              },
            },
          ],
        },
      ],
      // Not pictures: a key that isn't an image key, an image key without a declaration.
      seo: { ogImage: "https://example.test/a.png" },
      other: { key: "img_0000000003" },
      choice: { key: "abc", people: "none" },
    };
    const m = siteImageDeclarations(doc);
    expect([...m.keys()].sort()).toEqual(["img_0000000001", "img_0000000002"]);
    expect(m.get("img_0000000001")).toEqual({ people: "staff", athletes: [] });
    expect(m.get("img_0000000002")?.people).toBe("athletes");
    expect(m.get("img_0000000002")?.athletes.sort()).toEqual(["ath_aaaaaa01", "ath_aaaaaa02"]);
  });

  it("answers an empty map for anything that isn't a document", () => {
    expect(siteImageDeclarations(null).size).toBe(0);
    expect(siteImageDeclarations("img_0000000001").size).toBe(0);
  });
});

describe("a share image counts as a use", () => {
  it("keeps the picture from the purge as a declaration of nobody, and never narrows another", () => {
    const m = siteImageDeclarations({
      seo: { ogImageKey: "img_0000000005" },
      pages: [
        { seo: { ogImageKey: "img_0000000006" } },
        { sections: [{ image: { key: "img_0000000006", alt: {}, people: "staff" } }] },
      ],
    });
    expect(m.get("img_0000000005")).toEqual({ people: "none", athletes: [] });
    expect(m.get("img_0000000006")?.people).toBe("staff");
    // Not a picture key: ignored.
    expect(siteImageDeclarations({ seo: { ogImageKey: "stf_0000000001" } }).size).toBe(0);
    expect(siteImageDeclarations({ seo: { ogImageKey: "nope" } }).size).toBe(0);
  });
});

describe("strictestDeclaration", () => {
  it("only ever widens", () => {
    expect(
      strictestDeclaration(
        { people: "athletes", athletes: ["ath_aaaaaa01"] },
        { people: "none", athletes: [] },
      ),
    ).toEqual({ people: "athletes", athletes: ["ath_aaaaaa01"] });
    expect(strictestDeclaration(null, { people: "staff", athletes: [] })).toEqual({
      people: "staff",
      athletes: [],
    });
    expect(strictestDeclaration(null, null)).toBeNull();
  });
});

describe("siteImageDeclarationProblems", () => {
  it("needs tags on a picture of athletes and none elsewhere", () => {
    expect(siteImageDeclarationProblems({ people: "none" })).toEqual([]);
    expect(
      siteImageDeclarationProblems({ people: "athletes", athletes: ["ath_aaaaaa01"] }),
    ).toEqual([]);
    expect(siteImageDeclarationProblems({ people: "athletes", athletes: [] })).toHaveLength(1);
    expect(
      siteImageDeclarationProblems({ people: "staff", athletes: ["ath_aaaaaa01"] }),
    ).toHaveLength(1);
    expect(
      siteImageDeclarationProblems({
        people: "athletes",
        athletes: ["ath_aaaaaa01", "ath_aaaaaa01"],
      }),
    ).toHaveLength(1);
    expect(siteImageDeclarationProblems({ people: "everyone" })).toHaveLength(1);
  });
});

describe("keys and widths", () => {
  it("accepts site and staff photo keys and the five widths only", () => {
    expect(isSiteImageKey("img_abcdEFGH12")).toBe(true);
    expect(isSiteImageKey("stf_abcdEFGH12")).toBe(true);
    expect(isSiteImageKey("fil_abcdEFGH12")).toBe(false);
    expect(isSiteImageKey("img_../../etc")).toBe(false);
    expect([192, 480, 750, 960, 1600].every(isSiteImageWidth)).toBe(true);
    expect(isSiteImageWidth(1024)).toBe(false);
    expect(isSiteImageWidth("960")).toBe(false);
    expect(isSiteImageWidth(96)).toBe(false);
  });

  it("lists the avatar width apart from the page widths, in ascending order", () => {
    expect(SITE_IMAGE_AVATAR_WIDTH).toBe(192);
    expect([...SITE_IMAGE_CONTENT_WIDTHS]).toEqual([480, 750, 960, 1600]);
    expect([...SITE_IMAGE_WIDTHS]).toEqual([192, 480, 750, 960, 1600]);
    expect([...SITE_IMAGE_WIDTHS]).toEqual([...SITE_IMAGE_WIDTHS].sort((a, b) => a - b));
  });
});
