import { newPublicId } from "@academorix/db";
import {
  announcementState,
  publicSiteView,
  sitePublishProblems,
  siteSafetyProblems,
  type SiteFeesSection,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  announcementOf,
  buildSiteDocument,
  campChoices,
  downloadSlots,
  dubaiInstant,
  offerChoices,
  pictureSlots,
  plainMoney,
  type SiteIds,
} from "../site-seed";
import { SITE_ACADEMIES } from "../site-world";

/*
 * Elite's offers, camp and announcement bar (wave 3g, boards EditorSectionFees and
 * EditorAnnouncementBar), and the guardian quote's wording: never a child's name.
 */

const NOW = new Date("2026-11-15T08:00:00Z"); // Sun 15 Nov, 12:00 in Dubai
const elite = SITE_ACADEMIES.find((s) => s.slug === "elite")!;

const ids = (): SiteIds => {
  const map = <T>(
    xs: readonly T[],
    k: (x: T) => string,
    prefix: Parameters<typeof newPublicId>[0],
  ) => new Map(xs.map((x) => [k(x), newPublicId(prefix)]));
  const assets = new Set([
    ...[...pictureSlots(elite.content).values()].flatMap((p) =>
      p && typeof p === "object" && "asset" in p ? [String((p as { asset: string }).asset)] : [],
    ),
    ...elite.news.map((n) => n.cover),
  ]);
  return {
    ownerId: newPublicId("user"),
    pictures: new Map(
      [...assets].map((a, i) => [a, `img_seedpicture${String(i).padStart(4, "0")}`]),
    ),
    athletes: new Map(
      elite.pictures.flatMap((p) => p.athletes ?? []).map((a) => [a, newPublicId("athlete")]),
    ),
    teams: map(elite.teams, (t) => t.key, "team"),
    plans: map(elite.plans, (p) => p.key, "plan"),
    trials: map(elite.trials, (t) => t.key, "event"),
    staff: map(elite.coaches, (c) => c.person, "staff"),
    scopes: map(elite.branches, (b) => b.node, "scope"),
    downloads: new Map(
      [...downloadSlots(elite.content).keys()].map((a, i) => [a, `dl_seeddownload${i}`]),
    ),
    offers: new Map([
      ["sibling", "sibling"],
      ["term", newPublicId("discount")],
      ["earlybird", newPublicId("discount")],
    ]),
    camps: new Map([["winter", newPublicId("product")]]),
  };
};

describe("money without floats", () => {
  it("writes integer minor units as two digits", () => {
    expect(plainMoney(54_000)).toBe("540.00");
    expect(plainMoney(50)).toBe("0.50");
    expect(plainMoney(10_005)).toBe("100.05");
  });
});

describe("Elite's offers", () => {
  it("lists the sibling rule, a term offer and an early bird, and the camp", () => {
    const i = ids();
    expect(offerChoices(elite, i).map((c) => c.ref)).toEqual([
      "sibling",
      i.offers!.get("term"),
      i.offers!.get("earlybird"),
    ]);
    expect(campChoices(elite, i).map((c) => c.ref)).toEqual([i.camps!.get("winter")]);
    // An offer that could not be made is left out, the sibling rule needs nothing.
    const some = { ...i, offers: new Map([["sibling", "sibling"]]) };
    expect(offerChoices(elite, some).map((c) => c.ref)).toEqual(["sibling"]);
    expect(offerChoices(elite, { ...i, offers: undefined })).toEqual([]);
  });

  it("puts them in the fees section and passes the editor's checks", () => {
    const doc = buildSiteDocument(elite, ids(), NOW);
    const fees = doc.pages
      .flatMap((p) => p.sections)
      .find((s) => s.kind === "fees") as SiteFeesSection;
    expect(fees.offers).toHaveLength(3);
    expect(fees.camps).toHaveLength(1);
    expect(siteSafetyProblems(doc)).toEqual([]);
    expect(sitePublishProblems(doc)).toEqual([]);
    // The choices never reach a visitor: the live data carries their terms.
    expect(JSON.stringify(publicSiteView(doc))).not.toMatch(/dsc_|prd_|"sibling"/);
  });

  it("leaves the section as it was when no offers were made", () => {
    const doc = buildSiteDocument(elite, { ...ids(), offers: undefined, camps: undefined }, NOW);
    const fees = doc.pages
      .flatMap((p) => p.sections)
      .find((s) => s.kind === "fees") as SiteFeesSection;
    expect(fees.offers).toBeUndefined();
    expect(fees.camps).toBeUndefined();
    expect(doc.announcement?.offerRef).toBeUndefined();
  });
});

describe("Elite's announcement", () => {
  const i = ids();
  const bar = announcementOf(elite, i, NOW)!;

  it("says the day the early bird ends, with no price", () => {
    expect(bar.text.en).toBe("Early bird: winter camp until 6 December.");
    expect(bar.text.ar).toBe("الحجز المبكر لمعسكر الشتاء متاح حتى 6 ديسمبر.");
    expect(bar.text.ru).toBe("Ранняя запись: зимний лагерь до 6 декабря.");
    for (const l of ["en", "ar", "ru"] as const) expect(bar.text[l]).not.toContain("540.00");
    expect(bar.link?.label.en).toBe("See the offer");
    expect((bar.link?.label.en ?? "").length).toBeLessThanOrEqual(30);
    expect(bar.offerRef).toBe(i.offers!.get("earlybird"));
  });

  it("starts yesterday at Dubai midnight and ends with the offer at 23:59", () => {
    expect(bar.startsAt).toBe("2026-11-13T20:00:00.000Z"); // 14 Nov 00:00 Dubai
    expect(bar.endsAt).toBe("2026-12-06T19:59:00.000Z"); // 6 Dec 23:59 Dubai
    expect(dubaiInstant("2026-11-30", "23:59")).toBe("2026-11-30T19:59:00.000Z");
    expect(announcementState(bar, NOW)).toBe("live");
    expect(announcementState(bar, "2026-12-06T20:00:00Z")).toBe("ended");
  });

  it("is the document's bar, and the document passes the checks with it", () => {
    const doc = buildSiteDocument(elite, i, NOW);
    expect(doc.announcement?.offerRef).toBe(bar.offerRef);
    expect(siteSafetyProblems(doc)).toEqual([]);
    const view = publicSiteView(doc, undefined, {
      now: NOW,
      offers: new Map([[bar.offerRef!, "k3y_earlybird"]]),
    });
    expect(view.announcement?.offer).toBe("k3y_earlybird");
  });

  it("is none when the offer was not made", () => {
    expect(announcementOf(elite, { ...i, offers: new Map() }, NOW)).toBeNull();
    const ace = SITE_ACADEMIES.find((s) => s.slug === "ace")!;
    expect(announcementOf(ace, i, NOW)).toBeNull();
  });
});

describe("the guardian quote", () => {
  it("is signed with a first name and a role, never a child's name", () => {
    const quotes = buildSiteDocument(elite, ids(), NOW)
      .pages.flatMap((p) => p.sections)
      .filter((s) => s.kind === "quotes")
      .flatMap(
        (s) =>
          (
            s as unknown as {
              items: { quote: Record<string, string>; role: Record<string, string> }[];
            }
          ).items,
      );
    const first = quotes[0]!;
    expect(first.quote.en).toMatch(/^My son talks about/);
    expect(first.role.en).toBe("Fatima, parent of an U10 player");
    // The seed's only children are the demo world's: none is named in any quote or signature.
    const raw = JSON.stringify(quotes);
    expect(raw).not.toMatch(/Adam|Yousef|Layla/);
    for (const l of ["en", "ar", "ru"]) expect(first.role[l], l).toBeTruthy();
  });
});
