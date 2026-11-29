import { describe, expect, it } from "vitest";

import {
  isOrgHubDocument,
  ORG_HUB_LIMITS,
  orgHubDocument,
  orgHubLocales,
  orgHubMode,
  orgHubSaveProblems,
  orgHubSlugProblem,
  SITE_MAP_PROVIDER,
  siteMapChoice,
  suggestOrgHubSlug,
  type PublicOrgHub,
} from "../site-org";

const hub: PublicOrgHub = {
  name: "Horizon Sports Group",
  slug: "horizon",
  host: "horizon.sites.academorix.com",
  academies: [],
  forwardTo: null,
  policies: { privacy: "https://academorix.com/privacy", terms: "https://academorix.com/terms" },
};

describe("organisation hub: address and save checks", () => {
  it("uses the workspace address rules", () => {
    expect(orgHubSlugProblem("horizon")).toBeNull();
    expect(orgHubSlugProblem("Horizon")).toBe("invalid");
    expect(orgHubSlugProblem("api")).toBe("reserved");
    expect(orgHubSlugProblem("horizon-sandbox")).toBe("reserved");
  });

  it("suggests an address from the organisation's name, within the rules", () => {
    expect(suggestOrgHubSlug("Horizon Sports Group")).toBe("horizon-sports-group");
    expect(suggestOrgHubSlug("3 Lions")).toBe("group-3-lions");
    expect(suggestOrgHubSlug("Ab")).toBe("");
    const long = suggestOrgHubSlug("The Very Long Name Of A Sports Organisation In Dubai");
    expect(long.length).toBeLessThanOrEqual(32);
    expect(orgHubSlugProblem(long)).toBeNull();
  });

  it("lists only known academies with a published site, once each", () => {
    const known = [
      { tenantId: "ten_a", published: true },
      { tenantId: "ten_b", published: false },
    ];
    const ok = { enabled: true, slug: "horizon", academyIds: ["ten_a"] };
    expect(orgHubSaveProblems(ok, known)).toEqual([]);
    expect(orgHubSaveProblems({ ...ok, academyIds: ["ten_b"] }, known)).toEqual([
      "academy_not_published",
    ]);
    expect(orgHubSaveProblems({ ...ok, academyIds: ["ten_x"] }, known)).toEqual([
      "unknown_academy",
    ]);
    expect(orgHubSaveProblems({ ...ok, academyIds: ["ten_a", "ten_a"] }, known)).toEqual([
      "duplicate_academy",
    ]);
    expect(orgHubSaveProblems({ ...ok, slug: "x" }, known)).toEqual(["slug_invalid"]);
    const many = Array.from({ length: ORG_HUB_LIMITS.academies + 1 }, (_, i) => `ten_${i}`);
    expect(orgHubSaveProblems({ ...ok, academyIds: many }, known)).toContain("too_many_academies");
  });

  it("can't be switched on while no academy has a published site", () => {
    const none = [{ tenantId: "ten_b", published: false }];
    expect(orgHubSaveProblems({ enabled: true, slug: "coastline", academyIds: [] }, none)).toEqual([
      "nothing_published",
    ]);
    expect(orgHubSaveProblems({ enabled: false, slug: "coastline", academyIds: [] }, none)).toEqual(
      [],
    );
  });

  it("forwards with one live academy and is a page from two", () => {
    expect(orgHubMode(0)).toBe("none");
    expect(orgHubMode(1)).toBe("forward");
    expect(orgHubMode(3)).toBe("hub");
  });
});

describe("organisation hub: the public document", () => {
  it("has no pages, the hub part and every academy's language, English first", () => {
    const locales = orgHubLocales([["ar", "en"], ["ru"]]);
    expect(locales[0]).toBe("en");
    expect(new Set(locales)).toEqual(new Set(["en", "ar", "ru"]));
    const doc = orgHubDocument(hub, locales);
    expect(doc.pages).toEqual([]);
    expect(doc.defaultLocale).toBe("en");
    expect(isOrgHubDocument(doc)).toBe(true);
    expect(isOrgHubDocument({ ...doc, orgHub: undefined } as never)).toBe(false);
  });

  it("falls back to English when no academy says", () => {
    expect(orgHubLocales([])).toEqual(["en"]);
  });
});

describe("the map with consent", () => {
  it("offers no interactive map while no provider is on the sub-processor list", () => {
    expect(SITE_MAP_PROVIDER).toBeNull();
  });

  it("reads the visit's choice from the address only", () => {
    expect(siteMapChoice("live")).toBe("live");
    expect(siteMapChoice("simple")).toBe("simple");
    expect(siteMapChoice("ask")).toBe("ask");
    expect(siteMapChoice("yes")).toBeNull();
    expect(siteMapChoice(undefined)).toBeNull();
  });
});
