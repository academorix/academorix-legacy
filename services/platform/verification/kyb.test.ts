import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import type { CaseStatus, IndividualVerificationProvider } from "./domain";
import { VerificationAttemptRow, VerificationCaseRow } from "./entities";
import { getOrm } from "./orm";
import { handleVerificationWebhook } from "./webhook";

/*
 * KYB (17.4): owner / admin only, isolated per academy, and the business case is verified only
 * once the entity AND every required linked person are (webhook aggregation).
 */

async function academy(prefix: string) {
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
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const u = await identity.createUser({
    email: `${testSlug("kyb")}@example.test`,
    name: "Una Owner",
    password: null,
    givenName: "Una",
    familyName: "Owner",
  });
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
  const coach = authAs({
    tenantID: t.tenantId,
    userID: u.userId,
    grants: [grant("coach", t.rootPath)],
  });
  return { owner, coach };
}

// A provider whose "signature" is the JSON body itself: the handler's own logic is under test.
const fake: IndividualVerificationProvider = {
  key: "fake",
  createSession: async () => ({ sessionId: "x", launchUrl: "https://example.test" }),
  deleteEvidence: async () => "deleted",
  verifyWebhook: (_h, raw) => ({ ...JSON.parse(raw), occurredAt: new Date() }),
};

async function attempt(tenantId: string, caseId: string): Promise<string> {
  const sessionId = `s-${newPublicId("event")}`;
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    em.create(VerificationAttemptRow, {
      id: newPublicId("verificationAttempt") as never,
      tenantId: tenantId as never,
      caseId: caseId as never,
      attemptNo: 1,
      provider: "fake",
      providerSessionId: sessionId,
      result: null,
      reason: null,
      createdAt: new Date(),
      completedAt: null,
    });
    await em.flush();
  });
  return sessionId;
}

const deliver = (tenantId: string, caseId: string, sessionId: string, status: CaseStatus) =>
  handleVerificationWebhook(
    fake,
    {},
    JSON.stringify({
      eventKey: `${sessionId}:${status}`,
      sessionId,
      correlation: `${tenantId}:${caseId}`,
      status,
      reason: null,
    }),
  );

const statusOf = async (tenantId: string, caseId: string) =>
  withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) => await em.findOneOrFail(VerificationCaseRow, { id: caseId as never }),
  );

describe("business verification (KYB)", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;

  beforeAll(async () => {
    A = await academy("kyba");
    B = await academy("kybb");
  });

  it("only an owner / admin opens or reads it", async () => {
    await expect(
      verification.openBusinessCase({ idempotencyKey: idem() }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(verification.getBusinessCase({ authData: A.coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("opens once, links the owner as representative, and stays inside the academy", async () => {
    const opened = await verification.openBusinessCase(
      { idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(opened.businessCase?.purpose).toBe("business_payouts");
    expect(opened.parties).toEqual([
      expect.objectContaining({
        role: "authorized_representative",
        userId: A.owner.userID,
        required: true,
        status: "not_started",
      }),
    ]);
    const again = await verification.openBusinessCase(
      { idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(again.businessCase?.id).toBe(opened.businessCase?.id);
    expect((await verification.getBusinessCase({ authData: B.owner })).businessCase).toBeNull();
    await expect(
      verification.getCase({ id: opened.businessCase!.id }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("links only members of the academy, to an open business case", async () => {
    await expect(
      verification.addBusinessParty(
        { idempotencyKey: idem(), subjectUserId: B.coach.userID, role: "ubo" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" }); // B has no business case yet …
    await verification.openBusinessCase({ idempotencyKey: idem() }, { authData: B.owner });
    await expect(
      verification.addBusinessParty(
        { idempotencyKey: idem(), subjectUserId: A.coach.userID, role: "ubo" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" }); // … and A's coach is not its member
  });

  it("is verified only when the entity and every required person are", async () => {
    const t = A.owner.tenantID!;
    const w = await verification.addBusinessParty(
      { idempotencyKey: idem(), subjectUserId: A.coach.userID, role: "ubo" },
      { authData: A.owner },
    );
    const biz = w.businessCase!.id;
    const rep = w.parties.find((p) => p.role === "authorized_representative")!.caseId!;
    const ubo = w.parties.find((p) => p.role === "ubo")!.caseId!;

    expect(await verification.businessVerified({ authData: A.owner })).toEqual({
      verified: false,
      status: "not_started",
    });
    await deliver(t, biz, await attempt(t, biz), "verified");
    expect(await statusOf(t, biz)).toMatchObject({
      status: "in_progress",
      reason: "linked_persons_pending",
    });

    await deliver(t, rep, await attempt(t, rep), "verified");
    expect((await statusOf(t, biz)).status).toBe("in_progress"); // the UBO is still pending

    await deliver(t, ubo, await attempt(t, ubo), "verified");
    expect(await statusOf(t, biz)).toMatchObject({ status: "verified", reason: null });
    // The commerce Pay gate (17.6) reads this; B's own unverified case is untouched by A's.
    expect(await verification.businessVerified({ authData: A.owner })).toEqual({
      verified: true,
      status: "verified",
    });
    expect((await verification.businessVerified({ authData: B.owner })).verified).toBe(false);
  });
});
