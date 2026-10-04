import { describe, expect, it } from "vitest";

import { grant } from "../lib/testing";
import { articlesFor } from "./help-articles";
import { INTERCOM_ATTRIBUTE_KEYS, intercomAttributes, intercomUserHash } from "./intercom";
import { grantNotice } from "./notify";
import {
  effectiveStatus,
  isAcademyOwner,
  isGrantHours,
  isSpecialRoute,
  rootPathOf,
  seesAcademyGrants,
  validReason,
} from "./policy";

describe("support policy (spec 046)", () => {
  it("durations are 1, 4, 24 or 72 hours; reasons 10–500 characters", () => {
    expect([1, 4, 24, 72].every(isGrantHours)).toBe(true);
    expect([0, 2, 48, 73].some(isGrantHours)).toBe(false);
    expect(validReason("  Calendar sync broken  ")).toBe("Calendar sync broken");
    expect(() => validReason("too short")).toThrow(/10–500/);
    expect(() => validReason("x".repeat(501))).toThrow(/10–500/);
  });

  it("Property 5: academy authority is the owner's; owners and admins see academy grants", () => {
    const owner = { tenantID: "ten_x", grants: [grant("owner", "elite")] };
    const admin = { tenantID: "ten_x", grants: [grant("admin", "elite")] };
    const coach = { tenantID: "ten_x", grants: [grant("coach", "elite.u10")] };
    expect(isAcademyOwner(owner)).toBe(true);
    expect(isAcademyOwner(admin)).toBe(false);
    expect(isAcademyOwner({ ...owner, tenantID: null })).toBe(false);
    expect(seesAcademyGrants(admin)).toBe(true);
    expect(seesAcademyGrants(coach)).toBe(false);
  });

  it("an active grant past its expiry reads as expired before the sweep", () => {
    const past = new Date(Date.now() - 1000);
    expect(effectiveStatus("active", past)).toBe("expired");
    expect(effectiveStatus("revoked", past)).toBe("revoked");
    expect(effectiveStatus("active", new Date(Date.now() + 1000))).toBe("active");
  });

  it("root path and special routes", () => {
    expect(rootPathOf(["elite.dubai.u10", "elite.abudhabi"])).toBe("elite");
    expect(rootPathOf([])).toBeNull();
    expect(isSpecialRoute("medical", "/medical/profile/ath_1")).toBe(true);
    expect(isSpecialRoute("safety", "/safety/safeguarding/cases")).toBe(true);
    expect(isSpecialRoute("people", "/athletes/ath_1")).toBe(false);
  });

  it("help articles: longest prefix wins; unknown routes have none (search fallback)", () => {
    expect(articlesFor("/athletes/ath_1").map((x) => x.id)).toContain("add-athletes");
    expect(articlesFor("/settings/security").map((x) => x.id)).toEqual(["two-factor"]);
    expect(articlesFor("/nowhere")).toEqual([]);
  });

  it("grant notices name the operator only for 'entered', in English or Arabic", () => {
    const at = new Date("2026-10-04T10:00:00Z");
    expect(grantNotice("entered", "en", "Sam Support", at).body).toContain("Sam Support");
    expect(grantNotice("revoked", "en", null, at).title).toBe("Support access revoked");
    expect(grantNotice("created", "ar", null, at).title).toBe("تم منح صلاحية الدعم");
  });
});

describe("Intercom identity (Property 10, server half)", () => {
  it("user_hash is HMAC-SHA256(secret, user id), hex", () => {
    // Known vector: HMAC-SHA256("key", "The quick brown fox jumps over the lazy dog").
    expect(intercomUserHash("key", "The quick brown fox jumps over the lazy dog")).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    );
  });

  it("attributes are exactly the allow-list", () => {
    const attrs = intercomAttributes({
      userId: "usr_1",
      role: "owner",
      academyId: "ten_1",
      academyName: "Elite",
      plan: "growth",
      locale: "xx",
    });
    expect(Object.keys(attrs).sort()).toEqual([...INTERCOM_ATTRIBUTE_KEYS].sort());
    expect(attrs.locale).toBe("en");
  });
});
