import { describe, expect, it } from "vitest";

import { grant } from "../../../../../../../lib/testing";
import { pinnedChatwootOrigin } from "@academorix/api";

import {
  CHATWOOT_ATTRIBUTE_KEYS,
  chatwootAttributes,
  chatwootIdentifierHash,
} from "../../../support_chat/queries/chatwoot.query";
import supportSettingDefs from "../../../support_chat/support_chat.settings";
import { articlesFor } from "../../../support/functions/help-articles";
import {
  chatAudience,
  INTERCOM_ATTRIBUTE_KEYS,
  intercomAttributes,
  intercomJwt,
} from "../../../support_chat/queries/intercom.query";
import jwt from "jsonwebtoken";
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
} from "../../../support/functions/policy";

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

describe("Intercom identity (Property 10, server half)", () => {
  it("JWT is signed with secret and contains user_id + attributes, expires in 1h", () => {
    const secret = "test-secret";
    const userId = "usr_123";
    const attributes = intercomAttributes({
      userId: "usr_123",
      role: "owner",
      academyId: "ten_1",
      academyName: "Elite",
      plan: "growth",
      locale: "en",
    });

    const token = intercomJwt(secret, attributes);

    // Verify the JWT can be decoded and verified
    const decoded = jwt.verify(token, secret) as jwt.JwtPayload;
    expect(decoded.user_id).toBe(userId);
    expect(decoded.role).toBe("owner");
    expect(decoded.academy_id).toBe("ten_1");
    expect(decoded.academy_name).toBe("Elite");
    expect(decoded.plan).toBe("growth");
    expect(decoded.locale).toBe("en");

    // Verify expiration is ~1 hour (within 5 seconds tolerance)
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = decoded.exp ?? 0;
    const hourInSeconds = 3600;
    expect(Math.abs(expiresAt - now - hourInSeconds)).toBeLessThan(5);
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

describe("Chatwoot identity (HMAC identity validation, server half)", () => {
  it("identifier_hash is HMAC-SHA256 hex of the identifier with the inbox token", () => {
    // RFC 4231 test case 2 (key "Jefe"), the same function Chatwoot's OpenSSL::HMAC.hexdigest runs.
    expect(chatwootIdentifierHash("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
    const h = chatwootIdentifierHash("inbox-token", "usr_123");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(chatwootIdentifierHash("other-token", "usr_123")).not.toBe(h);
    expect(chatwootIdentifierHash("inbox-token", "usr_124")).not.toBe(h);
  });

  it("only the pinned Chatwoot origins pass, in the setting and in the server check alike", () => {
    const check = supportSettingDefs["support.chatwoot.baseUrl"].validate!;
    const validate = (v: string) => check(v, { parent: null });
    const ok = ["https://desk.figentra.com", "https://desk.figentra.com/"];
    const bad = [
      "https://evil.example",
      "http://desk.figentra.com",
      "https://desk.figentra.com.evil.example",
      "https://desk.figentra.com/packs",
      "https://crm.figentra.com",
      "https://desk.figentra.com:8443",
      "https://x.desk.figentra.com",
      // the old hosts are no longer pinned (Figentra Desk, owner decision 27 Nov)
      "https://support.academorix.com",
      "https://support.academorix.online",
      "https://support.staging.academorix.online",
    ];
    for (const u of ok) {
      expect(validate(u), u).toBeNull();
      expect(pinnedChatwootOrigin(u), u).not.toBeNull();
    }
    for (const u of bad) {
      expect(validate(u), u).not.toBeNull();
      expect(pinnedChatwootOrigin(u), u).toBeNull();
    }
    expect(validate("")).toBeNull();
  });

  it("custom attributes are exactly the allow-list (Intercom's data, the user id is the identifier)", () => {
    const attrs = chatwootAttributes({
      role: "owner",
      academyId: "ten_1",
      academyName: "Elite",
      plan: "growth",
      locale: "xx",
    });
    expect(Object.keys(attrs).sort()).toEqual([...CHATWOOT_ATTRIBUTE_KEYS].sort());
    expect(attrs.locale).toBe("en");
    // Nothing Intercom does not get: the same keys minus user_id (sent as the identifier).
    expect([...CHATWOOT_ATTRIBUTE_KEYS, "user_id"].sort()).toEqual(
      [...INTERCOM_ATTRIBUTE_KEYS].sort(),
    );
  });
});

describe("chatAudience (criteria 6.7, 6.10)", () => {
  const base = {
    consoleRole: null,
    grantRoles: ["guardian"],
    chatEnabled: false,
    chatMobile: true,
    guardianConsent: true,
  };

  it("staff follow the academy setting, never the mobile flag", () => {
    expect(chatAudience({ ...base, consoleRole: "admin", chatEnabled: true })).toEqual({
      role: "admin",
    });
    expect(chatAudience({ ...base, consoleRole: "admin", chatEnabled: false })).toEqual({
      off: "disabled",
    });
  });

  it("a guardian chats only with the academy switch, the platform setting and their consent", () => {
    const on = { ...base, chatEnabled: true };
    // All three on: an identity.
    expect(chatAudience(on)).toEqual({ role: "guardian" });
    expect(chatAudience({ ...on, grantRoles: ["parent_guardian"] })).toEqual({
      role: "guardian",
    });
    // Owner decision 2026-11-13: academy off + platform on + consent → disabled.
    expect(chatAudience({ ...on, chatEnabled: false })).toEqual({ off: "disabled" });
    expect(chatAudience({ ...on, chatMobile: false })).toEqual({ off: "disabled" });
    expect(chatAudience({ ...on, guardianConsent: false })).toEqual({ off: "no_consent" });
  });

  it("the academy setting alone never opens chat for a guardian", () => {
    expect(chatAudience({ ...base, chatEnabled: true, chatMobile: false })).toEqual({
      off: "disabled",
    });
  });

  it("an athlete or a member without roles is not an audience", () => {
    const on = { ...base, chatEnabled: true };
    expect(chatAudience({ ...on, grantRoles: ["athlete"] })).toEqual({ off: "not_staff" });
    expect(chatAudience({ ...on, grantRoles: [null] })).toEqual({ off: "not_staff" });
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
