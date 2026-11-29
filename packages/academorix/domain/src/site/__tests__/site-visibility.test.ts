import { describe, expect, it } from "vitest";

import {
  SITE_MAINTENANCE_MAX_DAYS,
  SITE_PASSWORD_MAX,
  SITE_PASSWORD_MIN,
  SITE_VISIBILITY_MODES,
  effectiveSiteVisibility,
  isSiteVisibilityMode,
  shownMaintenanceEnd,
  siteContactProblem,
  siteHoldingMode,
  siteListed,
  siteMaintenanceProblem,
  sitePasswordProblem,
  siteServesDocument,
} from "../site-visibility";

describe("site visibility modes", () => {
  it("knows exactly the four modes", () => {
    expect(SITE_VISIBILITY_MODES).toEqual(["coming_soon", "password", "live", "maintenance"]);
    for (const m of SITE_VISIBILITY_MODES) expect(isSiteVisibilityMode(m)).toBe(true);
    for (const m of ["", "LIVE", "private", null, 3]) expect(isSiteVisibilityMode(m)).toBe(false);
  });

  it("defaults a new academy (nothing chosen, nothing published) to coming soon", () => {
    expect(effectiveSiteVisibility(null, false)).toBe("coming_soon");
    expect(effectiveSiteVisibility(undefined, false)).toBe("coming_soon");
  });

  it("keeps an academy that was live before the feature live (nothing chosen, published)", () => {
    expect(effectiveSiteVisibility(null, true)).toBe("live");
  });

  it("an explicit choice is sticky, whatever is published", () => {
    for (const m of SITE_VISIBILITY_MODES) {
      expect(effectiveSiteVisibility(m, true)).toBe(m);
      expect(effectiveSiteVisibility(m, false)).toBe(m);
    }
  });

  it("serves the document only live, or password when unlocked, and only when published", () => {
    expect(siteServesDocument("live", true, false)).toBe(true);
    expect(siteServesDocument("password", true, true)).toBe(true);
    expect(siteServesDocument("password", true, false)).toBe(false);
    expect(siteServesDocument("coming_soon", true, true)).toBe(false);
    expect(siteServesDocument("maintenance", true, true)).toBe(false);
    expect(siteServesDocument("live", false, true)).toBe(false);
  });

  it("names the holding page served instead", () => {
    expect(siteHoldingMode("live", true, false)).toBeNull();
    expect(siteHoldingMode("live", false, false)).toBe("coming_soon");
    expect(siteHoldingMode("coming_soon", true, true)).toBe("coming_soon");
    expect(siteHoldingMode("password", true, false)).toBe("password");
    expect(siteHoldingMode("password", true, true)).toBeNull();
    // Nothing published behind the password: there is nothing to unlock yet.
    expect(siteHoldingMode("password", false, false)).toBe("coming_soon");
    expect(siteHoldingMode("maintenance", true, true)).toBe("maintenance");
    expect(siteHoldingMode("maintenance", false, false)).toBe("maintenance");
  });

  it("lists only a live site (search, robots, sitemap, llms.txt)", () => {
    expect(siteListed("live")).toBe(true);
    for (const m of ["coming_soon", "password", "maintenance"] as const)
      expect(siteListed(m)).toBe(false);
  });
});

describe("the site password", () => {
  it("needs 8 to 128 characters, not all blank", () => {
    expect(sitePasswordProblem("a".repeat(SITE_PASSWORD_MIN - 1))).toBe("password_short");
    expect(sitePasswordProblem(" ".repeat(SITE_PASSWORD_MIN))).toBe("password_short");
    expect(sitePasswordProblem("a".repeat(SITE_PASSWORD_MIN))).toBeNull();
    expect(sitePasswordProblem("a".repeat(SITE_PASSWORD_MAX))).toBeNull();
    expect(sitePasswordProblem("a".repeat(SITE_PASSWORD_MAX + 1))).toBe("password_long");
    // Characters, not UTF-16 units: eight Arabic letters are eight.
    expect(sitePasswordProblem("كلمةسرية")).toBeNull();
  });
});

describe("maintenance end time", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  it("is optional, must be an ISO instant ahead, at most 30 days", () => {
    expect(siteMaintenanceProblem(null, now)).toBeNull();
    expect(siteMaintenanceProblem("", now)).toBeNull();
    expect(siteMaintenanceProblem("tomorrow", now)).toBe("until_invalid");
    expect(siteMaintenanceProblem("2026-11-27T11:59:00Z", now)).toBe("until_past");
    expect(siteMaintenanceProblem("2026-11-27T18:00:00Z", now)).toBeNull();
    const far = new Date(now.getTime() + (SITE_MAINTENANCE_MAX_DAYS + 1) * 86_400_000);
    expect(siteMaintenanceProblem(far.toISOString(), now)).toBe("until_far");
  });

  it("is shown only while it is ahead", () => {
    expect(shownMaintenanceEnd("2026-11-27T18:00:00Z", now)).toBe("2026-11-27T18:00:00Z");
    expect(shownMaintenanceEnd("2026-11-27T10:00:00Z", now)).toBeNull();
    expect(shownMaintenanceEnd(null, now)).toBeNull();
  });
});

describe("the holding page's contact", () => {
  it("takes a phone and an email, both optional", () => {
    expect(siteContactProblem(null, null)).toBeNull();
    expect(siteContactProblem("+971 4 123 4567", "hello@falcons.example")).toBeNull();
    expect(siteContactProblem("call us", null)).toBe("phone_invalid");
    expect(siteContactProblem(null, "not an email")).toBe("email_invalid");
  });
});
