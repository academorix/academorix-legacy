import { describe, expect, it } from "vitest";

import { grant } from "#lib/testing";

import supportSettingDefs from "../../../support_chat/support_chat.settings";
import { articlesFor } from "../../../support/functions/help-articles.function";
import { grantNotice } from "../../services/notify.service";
import {
  DEFAULT_GRANT_HOURS,
  effectiveStatus,
  isAcademyOwner,
  isGrantHours,
  MAX_GRANT_HOURS,
  isSpecialRoute,
  operatorFactorSatisfied,
  requireOperatorFlag,
  rootPathOf,
  seesAcademyGrants,
  validReason,
} from "../../../support/functions/policy.function";

describe("support policy (spec 046)", () => {
  it("durations are 1, 4, 24, 72 hours or 7 days; reasons 10–500 characters", () => {
    expect([1, 4, 24, 72, 168].every(isGrantHours)).toBe(true);
    expect([0, 2, 48, 73, 169, 336].some(isGrantHours)).toBe(false);
    // Owner decision P-11 (2026-11-10): 24 hours by default, 7 days at most.
    expect(DEFAULT_GRANT_HOURS).toBe(24);
    expect(MAX_GRANT_HOURS).toBe(168);
    expect(isGrantHours(DEFAULT_GRANT_HOURS)).toBe(true);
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
    expect(isSpecialRoute("people", "/people/athletes/ath_1")).toBe(false);
  });

  it("5.3: the operator console needs a second factor on this sign-in, failing closed", () => {
    const op = { operator: true, actingFor: null };
    expect(operatorFactorSatisfied({ ...op, secondFactor: "totp" })).toBe(true);
    expect(operatorFactorSatisfied({ ...op, secondFactor: "backup_code" })).toBe(true);
    expect(operatorFactorSatisfied({ ...op, secondFactor: "passkey" })).toBe(true);
    // Password / magic link / social / trusted device: no factor recorded.
    expect(operatorFactorSatisfied({ ...op, secondFactor: null })).toBe(false);
    expect(operatorFactorSatisfied(op)).toBe(false);
    expect(operatorFactorSatisfied({ ...op, secondFactor: "sms" as never })).toBe(false);
    // Not an operator, or inside an Impersonation Session: never.
    expect(operatorFactorSatisfied({ operator: false, secondFactor: "totp" })).toBe(false);
    expect(operatorFactorSatisfied({ secondFactor: "passkey" })).toBe(false);
    expect(operatorFactorSatisfied({ ...op, secondFactor: "totp", actingFor: actingFor() })).toBe(
      false,
    );
  });

  it("5.3: requireOperatorFlag — not_found without the flag, permission_denied without a factor", () => {
    expect(() => requireOperatorFlag({ operator: false, secondFactor: "totp" })).toThrow(
      expect.objectContaining({ code: "not_found" }),
    );
    expect(() =>
      requireOperatorFlag({ operator: true, secondFactor: "totp", actingFor: actingFor() }),
    ).toThrow(expect.objectContaining({ code: "not_found" }));
    expect(() => requireOperatorFlag({ operator: true, secondFactor: null })).toThrow(
      expect.objectContaining({ code: "permission_denied" }),
    );
    expect(() => requireOperatorFlag({ operator: true, secondFactor: "passkey" })).not.toThrow();
  });

  it("help articles: longest prefix wins; unknown routes have none (search fallback)", () => {
    expect(articlesFor("/people/athletes/ath_1").map((x) => x.id)).toContain("add-athletes");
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

describe("support.chat.provider (ACA-2884: in-app support only)", () => {
  it("offers none only, and defaults to none", () => {
    const def = supportSettingDefs["support.chat.provider"];
    expect(def.default).toBe("none");
    expect(def.ui?.options?.map((o) => o.id)).toEqual(["none"]);
  });

  it("the chat's retired switches, consent and workspace settings are gone from the Registry", () => {
    // Settings migration 5 resets their stored values; only the provider is left in the group.
    const chatKeys = Object.entries(supportSettingDefs)
      .filter(([, def]) => def.group === "chat")
      .map(([key]) => key);
    expect(chatKeys).toEqual(["support.chat.provider"]);
    expect(
      Object.keys(supportSettingDefs).filter((key) => key.startsWith("support.chat.")),
    ).toEqual(["support.chat.provider"]);
  });
});

function actingFor() {
  return {
    operatorUserID: "usr_op",
    operatorName: "Sam Support",
    grantID: "sag_1",
    grantScope: "account",
    sessionID: "ims_1",
    special: false,
    expiresAt: "2026-10-05T00:00:00Z",
  };
}
