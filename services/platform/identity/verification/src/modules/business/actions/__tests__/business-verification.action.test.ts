import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, tenancy, verification } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import type {
  CaseStatus,
  IndividualVerificationProvider,
} from "../../../verification/functions/domain.function";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
} from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { DEFAULT_VERIFICATION_POLICY, KYB_GATES } from "../../../cases/functions/policy.function";
import { handleVerificationWebhook } from "../../../verification/actions/webhook.action";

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
  return { owner, coach, tenantId: t.tenantId, rootPath: t.rootPath };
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

  it("the writes need settings.tenant.edit at the academy's root: a branch-only admin is refused", async () => {
    const C = await academy("kybc");
    const branch = (role: string) =>
      authAs({ tenantID: C.tenantId, grants: [grant(role, `${C.rootPath}.branch_one`)] });
    for (const who of [branch("admin"), branch("owner")]) {
      await expect(
        verification.openBusinessCase({ idempotencyKey: idem() }, { authData: who }),
      ).rejects.toMatchObject({
        code: "permission_denied",
        message: expect.stringMatching(/settings\.tenant\.edit/),
      });
      await expect(
        verification.addBusinessParty(
          { idempotencyKey: idem(), subjectUserId: C.coach.userID, role: "ubo" },
          { authData: who },
        ),
      ).rejects.toMatchObject({
        code: "permission_denied",
        message: expect.stringMatching(/settings\.tenant\.edit/),
      });
      await expect(
        verification.linkBusinessParty(
          {
            idempotencyKey: idem(),
            partyId: newPublicId("verificationParty"),
            subjectUserId: C.coach.userID,
          },
          { authData: who },
        ),
      ).rejects.toMatchObject({
        code: "permission_denied",
        message: expect.stringMatching(/settings\.tenant\.edit/),
      });
    }
    // Nothing was opened by the refused calls.
    expect((await verification.getBusinessCase({ authData: C.owner })).businessCase).toBeNull();
    // An admin at the academy's root opens it and adds a party.
    const rootAdmin = authAs({ tenantID: C.tenantId, grants: [grant("admin", C.rootPath)] });
    const opened = await verification.openBusinessCase(
      { idempotencyKey: idem() },
      { authData: rootAdmin },
    );
    expect(opened.businessCase?.purpose).toBe("business_payouts");
    const added = await verification.addBusinessParty(
      { idempotencyKey: idem(), subjectUserId: C.coach.userID, role: "ubo" },
      { authData: rootAdmin },
    );
    expect(added.parties.map((p) => p.userId)).toContain(C.coach.userID);
  });

  it("acting for the business case needs settings.tenant.edit at the root: consent, session, appeal", async () => {
    const D = await academy("kybd");
    const opened = await verification.openBusinessCase(
      { idempotencyKey: idem() },
      { authData: D.owner },
    );
    const id = opened.businessCase?.id ?? "";
    expect(id).not.toBe("");
    const branch = (role: string) =>
      authAs({ tenantID: D.tenantId, grants: [grant(role, `${D.rootPath}.branch_one`)] });
    const refused = {
      code: "permission_denied",
      message: expect.stringMatching(/settings\.tenant\.edit/),
    };
    for (const who of [branch("admin"), branch("owner")]) {
      await expect(
        verification.recordConsent(
          { id, idempotencyKey: idem(), noticeVersion: "kyb-1", locale: "en" },
          { authData: who },
        ),
      ).rejects.toMatchObject(refused);
      await expect(
        verification.createSession({ id, idempotencyKey: idem(), locale: "en" }, { authData: who }),
      ).rejects.toMatchObject(refused);
      await expect(
        verification.appealCase({ id, idempotencyKey: idem() }, { authData: who }),
      ).rejects.toMatchObject(refused);
    }
    // Nothing was recorded by the refused calls.
    expect(
      (await verification.getBusinessCase({ authData: D.owner })).businessCase?.consented,
    ).toBe(false);
    // An admin at the academy's root acts for it: the consent is recorded, and an appeal meets the
    // case's own rule (only a rejected case is appealed), past the permission.
    const rootAdmin = authAs({ tenantID: D.tenantId, grants: [grant("admin", D.rootPath)] });
    const consented = await verification.recordConsent(
      { id, idempotencyKey: idem(), noticeVersion: "kyb-1", locale: "en" },
      { authData: rootAdmin },
    );
    expect(consented.consented).toBe(true);
    await expect(
      verification.appealCase({ id, idempotencyKey: idem() }, { authData: rootAdmin }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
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
      // The moments KYB is required before, by default (ID-D18), since 0dd5219eea
      // "feat(verification): verification.* KYC / KYB policy settings (ACA-704)".
      requiredBefore: ["first_payout", "connect_paid_plan"],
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
      // The moments KYB is required before, by default (ID-D18), since 0dd5219eea
      // "feat(verification): verification.* KYC / KYB policy settings (ACA-704)".
      requiredBefore: ["first_payout", "connect_paid_plan"],
    });
    expect((await verification.businessVerified({ authData: B.owner })).verified).toBe(false);
    // 0dd5219eea (ACA-704): requiredBefore is the academy's verification.kyb.requiredBefore policy,
    // here the default (both gates), on every answer whatever the case status.
    expect([...DEFAULT_VERIFICATION_POLICY.kybRequiredBefore]).toEqual([...KYB_GATES]);
    expect((await verification.businessVerified({ authData: B.owner })).requiredBefore).toEqual([
      ...DEFAULT_VERIFICATION_POLICY.kybRequiredBefore,
    ]);
  });

  it("keeps registry / document people as unmatched parties until an owner links them", async () => {
    const t = B.owner.tenantID!;
    const biz = (await verification.getBusinessCase({ authData: B.owner })).businessCase!.id;
    const withPeople: IndividualVerificationProvider = {
      ...fake,
      businessPeople: (raw) => JSON.parse(raw).people,
    };
    const sessionId = await attempt(t, biz);
    const people = [
      { ref: "ref-ubo-1", role: "ubo", source: "registry", email: null },
      { ref: "ref-dir-1", role: "director", source: "document", email: null },
    ];
    const body = JSON.stringify({
      eventKey: `${sessionId}:verified`,
      sessionId,
      correlation: `${t}:${biz}`,
      status: "verified",
      reason: null,
      people,
    });
    await handleVerificationWebhook(withPeople, {}, body);
    await handleVerificationWebhook(withPeople, {}, body); // a replay adds nothing

    const w = await verification.getBusinessCase({ authData: B.owner });
    const ubo = w.parties.find((p) => p.role === "ubo")!;
    expect(ubo).toMatchObject({ userId: null, source: "registry", required: true, caseId: null });
    expect(w.parties.find((p) => p.role === "director")).toMatchObject({
      userId: null,
      source: "document",
      required: false,
    });
    expect(w.parties.filter((p) => p.userId === null)).toHaveLength(2);
    expect(w.missingRoles).toEqual(["ubo"]);
    // The unmatched required person keeps the business case waiting.
    expect(await statusOf(t, biz)).toMatchObject({
      status: "in_progress",
      reason: "linked_persons_pending",
    });

    await expect(
      verification.linkBusinessParty(
        { partyId: ubo.id, idempotencyKey: idem(), subjectUserId: A.coach.userID },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" }); // not a member of B
    await expect(
      verification.linkBusinessParty(
        { partyId: ubo.id, idempotencyKey: idem(), subjectUserId: B.coach.userID },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" }); // A cannot see B's party

    const linked = await verification.linkBusinessParty(
      { partyId: ubo.id, idempotencyKey: idem(), subjectUserId: B.coach.userID },
      { authData: B.owner },
    );
    expect(linked.missingRoles).toEqual([]);
    expect(linked.parties.find((p) => p.id === ubo.id)).toMatchObject({
      userId: B.coach.userID,
      status: "not_started",
    });
  });
});
