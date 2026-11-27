import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { VerificationCaseRow } from "./entities";
import { getOrm } from "./orm";
import { academyMark, standsVerified, verifiedNow, type MarkCase } from "./site-marks";

/*
 * The "Verified" rule for academy websites (SITE-T34, ACA-1045; CTO decision 26 Nov): a mark only
 * when the case that decides stands verified now (not expired, not revoked); any doubt is no mark.
 */

const NOW = new Date("2026-11-27T12:00:00Z");
const day = (iso: string) => new Date(iso);

const verified = (over: Partial<MarkCase> = {}): MarkCase => ({
  status: "verified",
  verifiedAt: day("2026-10-01T09:00:00Z"),
  expiresAt: null,
  updatedAt: day("2026-10-01T09:00:00Z"),
  consentWithdrawn: false,
  ...over,
});

describe("standsVerified", () => {
  it("a verified case with a past day and no expiry stands", () => {
    expect(standsVerified(verified(), NOW)).toBe(true);
  });

  it("expired by its date, or by its status, does not stand", () => {
    expect(standsVerified(verified({ expiresAt: day("2026-11-27T12:00:00Z") }), NOW)).toBe(false);
    expect(standsVerified(verified({ expiresAt: day("2026-11-01T00:00:00Z") }), NOW)).toBe(false);
    expect(standsVerified(verified({ expiresAt: day("2027-01-01T00:00:00Z") }), NOW)).toBe(true);
    expect(standsVerified(verified({ status: "expired" }), NOW)).toBe(false);
  });

  it("revoked consent, a missing or future day, or a broken date is no mark", () => {
    expect(standsVerified(verified({ consentWithdrawn: true }), NOW)).toBe(false);
    expect(standsVerified(verified({ verifiedAt: null }), NOW)).toBe(false);
    expect(standsVerified(verified({ verifiedAt: day("2026-12-01T00:00:00Z") }), NOW)).toBe(false);
    expect(standsVerified(verified({ verifiedAt: new Date("not a date") }), NOW)).toBe(false);
    expect(standsVerified(verified({ expiresAt: new Date("not a date") }), NOW)).toBe(false);
    expect(standsVerified(null, NOW)).toBe(false);
  });

  it("only the status verified stands", () => {
    for (const status of ["rejected", "cancelled", "in_progress", "needs_review", "submitted"])
      expect(standsVerified(verified({ status }), NOW)).toBe(false);
  });
});

describe("verifiedNow", () => {
  it("no decided case is no mark", () => {
    expect(verifiedNow([], NOW)).toBeNull();
    expect(verifiedNow([verified({ status: "in_progress" })], NOW)).toBeNull();
  });

  it("the latest decision decides: a newer rejection or cancellation revokes", () => {
    const old = verified();
    for (const status of ["rejected", "cancelled", "expired"])
      expect(
        verifiedNow([old, verified({ status, updatedAt: day("2026-11-10T00:00:00Z") })], NOW),
      ).toBeNull();
  });

  it("a re-check still in progress keeps a standing mark", () => {
    const at = verifiedNow(
      [verified(), verified({ status: "in_progress", updatedAt: day("2026-11-20T00:00:00Z") })],
      NOW,
    );
    expect(at?.toISOString()).toBe("2026-10-01T09:00:00.000Z");
  });

  it("a newer verification after a rejection restores the mark", () => {
    const at = verifiedNow(
      [
        verified({ status: "rejected", updatedAt: day("2026-09-01T00:00:00Z"), verifiedAt: null }),
        verified(),
      ],
      NOW,
    );
    expect(at).not.toBeNull();
  });
});

describe("academyMark", () => {
  it("the business check and every required person must stand; answers the business day", () => {
    expect(academyMark([verified()], [verified(), verified()], NOW)).toBe("2026-10-01");
    expect(academyMark([verified()], [], NOW)).toBe("2026-10-01");
  });

  it("a required person not linked, expired or withdrawn takes the mark away", () => {
    expect(academyMark([verified()], [null], NOW)).toBeNull();
    expect(
      academyMark([verified()], [verified({ expiresAt: day("2026-11-01T00:00:00Z") })], NOW),
    ).toBeNull();
    expect(academyMark([verified()], [verified({ consentWithdrawn: true })], NOW)).toBeNull();
  });

  it("no business check, or one that does not stand, is no mark", () => {
    expect(academyMark([], [verified()], NOW)).toBeNull();
    expect(academyMark([verified({ status: "needs_review" })], [], NOW)).toBeNull();
  });
});

/* ---- The internal read (needs the Encore test runtime) ---- */

async function academyWithCoach(prefix: string): Promise<{ tenantId: string; coach: AuthData }> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const u = await identity.createUser({
    email: `${testSlug("marks")}@example.test`,
    name: "Coach Mark",
    password: null,
    givenName: "Coach",
    familyName: "Mark",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await identity.addMembership({
    userId: u.userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: u.userId, role: "coach", scopeId: t.rootScopeId },
    { authData: owner },
  );
  return {
    tenantId: t.tenantId,
    coach: authAs({ tenantID: t.tenantId, userID: u.userId, grants: [grant("coach", t.rootPath)] }),
  };
}

describe("siteMarks (internal read)", () => {
  let A: { tenantId: string; coach: AuthData };
  let B: { tenantId: string; coach: AuthData };

  beforeAll(async () => {
    A = await academyWithCoach("marka");
    B = await academyWithCoach("markb");
    // The coach of A passes their own identity check (the decision is written as the webhook would).
    const c = await verification.openCase(
      { idempotencyKey: idem(), purpose: "staff_onboarding" },
      { authData: A.coach },
    );
    await withTenant(await getOrm(), A.coach, (em) =>
      em.nativeUpdate(
        VerificationCaseRow,
        { id: c.id as never },
        {
          status: "verified",
          verifiedAt: new Date(Date.now() - 60_000),
          updatedAt: new Date(Date.now() - 60_000),
        },
      ),
    );
  });

  it("a malformed academy id answers no mark", async () => {
    const r = await verification.siteMarks({ tenantId: "not-a-tenant", coachRefs: [] });
    expect(r).toEqual({ academy: { verified: false, checkedOn: null }, coaches: {} });
  });

  it("an academy with no business check shows no academy mark", async () => {
    const r = await verification.siteMarks({ tenantId: A.tenantId, coachRefs: [] });
    expect(r).toEqual({ academy: { verified: false, checkedOn: null }, coaches: {} });
  });

  it("a person's verified identity check never makes the academy verified", async () => {
    const r = await verification.siteMarks({ tenantId: A.tenantId, coachRefs: [] });
    expect(r.academy.verified).toBe(false);
  });

  it("a staff ref that is not an active staff record of the academy gets no mark", async () => {
    const stranger = newPublicId("staff");
    const r = await verification.siteMarks({
      tenantId: A.tenantId,
      coachRefs: [stranger, "stf_malformed"],
    });
    expect(r.coaches).toEqual({});
  });

  it("another academy's verified cases never mark this one", async () => {
    const r = await verification.siteMarks({ tenantId: B.tenantId, coachRefs: [] });
    expect(r).toEqual({ academy: { verified: false, checkedOn: null }, coaches: {} });
  });
});
