import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { verification } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { startSession } from "./api";
import {
  VerificationCaseRow,
  VerificationEvidenceRow,
  VerificationPartyRow,
  WebhookEventRow,
} from "./entities";
import { deleteDueEvidence, expireTenant, reconcileTenant } from "./jobs";
import { getOrm } from "./orm";
import { fakeDidit, signedEvent, verificationWorld, type FakeDidit, type VerificationWorld } from "./test-world";
import { handleProviderWebhook } from "./webhook";

/*
 * End to end through the real Didit adapter against an in-memory Didit: open → consent → session
 * → signed webhooks (ordering, duplicates, reversal) → KYB key people + linked-person cases →
 * aggregation → evidence deletion → expiry → reconciliation.
 */

const CONSOLE = "https://console.example.test";
let W: VerificationWorld;
let D: FakeDidit;

const providers = () => ({ kyc: D.provider, kyb: D.provider });
const resolve = () => D.provider;

async function open(a: VerificationWorld["coach"], purpose: string) {
  const c = await verification.openCase({ idempotencyKey: idem(), purpose }, { authData: a });
  await verification.recordConsent(
    { id: c.id, idempotencyKey: idem(), noticeVersion: "kyc-2026-10", locale: "en" },
    { authData: a },
  );
  return c.id;
}

async function caseRow(id: string) {
  return withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOneOrFail(VerificationCaseRow, { id: id as never }),
  );
}

const send = (sessionId: string, status: string, opts: Parameters<typeof signedEvent>[2] = {}) => {
  const e = signedEvent(sessionId, status, opts);
  return handleProviderWebhook(D.provider, e.headers, e.raw);
};

const approvedDecision = (dob = "1990-01-01") => ({
  id_verifications: [
    { status: "Approved", issuing_state: "ARE", document_type: "Passport", date_of_birth: dob, expiration_date: "2031-01-01", warnings: [] },
  ],
});

beforeAll(async () => {
  W = await verificationWorld("verflow");
  D = fakeDidit();
});

describe("KYC", () => {
  let caseId: string;
  let sessionId: string;

  it("a session needs consent, then starts with our ids only", async () => {
    const c = await verification.openCase({ idempotencyKey: idem(), purpose: "staff_onboarding" }, { authData: W.coach });
    await expect(startSession(W.coach, { id: c.id, locale: "en" }, providers(), CONSOLE)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await verification.recordConsent(
      { id: c.id, idempotencyKey: idem(), noticeVersion: "kyc-2026-10", locale: "en" },
      { authData: W.coach },
    );
    await expect(
      startSession(W.coach, { id: c.id, locale: "en", returnUrl: "https://evil.example/x" }, providers(), CONSOLE),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const s = await startSession(W.coach, { id: c.id, locale: "en", returnUrl: `${CONSOLE}/verify` }, providers(), CONSOLE);
    expect(s.case.status).toBe("session_created");
    expect(s.case.nextStep).toBe("continue");
    caseId = c.id;
    sessionId = D.sessions.at(-1)!;
    expect(D.created.at(-1)).toMatchObject({ vendor_data: W.coach.userID, workflow_id: "wf-kyc-test" });
  });

  it("an unsigned or mis-signed webhook changes nothing", async () => {
    const e = signedEvent(sessionId, "Approved");
    expect((await handleProviderWebhook(D.provider, {}, e.raw)).status).toBe(401);
    expect((await handleProviderWebhook(D.provider, { "x-signature": "bad" }, e.raw)).status).toBe(401);
    expect((await caseRow(caseId)).status).toBe("session_created");
  });

  it("applies signed events in order, once; an older event never undoes a newer one", async () => {
    const t = Math.floor(Date.now() / 1000);
    expect((await send(sessionId, "In Progress", { createdAt: t - 10 })).status).toBe(200);
    expect((await caseRow(caseId)).status).toBe("in_progress");
    const approved = signedEvent(sessionId, "Approved", { createdAt: t, decision: approvedDecision() });
    expect((await handleProviderWebhook(D.provider, approved.headers, approved.raw)).status).toBe(200);
    expect((await handleProviderWebhook(D.provider, approved.headers, approved.raw)).body).toMatchObject({
      duplicate: true,
    });
    await send(sessionId, "In Progress", { createdAt: t - 5 }); // late, older
    const c = await caseRow(caseId);
    expect(c.status).toBe("verified");
    expect(c.facts).toEqual({ documentCountry: "ARE", documentType: "passport", documentExpiry: "2031-01-01", isAdult: true });
    expect(c.expiresAt?.toISOString()).toBe("2031-01-01T23:59:59.000Z");
    const ledger = await withGlobal(await getOrm(), (em) => em.count(WebhookEventRow, { provider: "didit" }));
    expect(ledger).toBeGreaterThan(0);
  });

  it("a reversed decision goes to a person, never silently flips", async () => {
    await send(sessionId, "Declined", { createdAt: Math.floor(Date.now() / 1000) + 1 });
    const c = await caseRow(caseId);
    expect(c.status).toBe("needs_review");
    expect(c.reasons).toContain("manual_review_required");
  });

  it("an unknown session answers 404 so the provider retries", async () => {
    expect((await send("no-such-session", "Approved")).status).toBe(404);
  });

  it("an under-18 result is never auto-verified", async () => {
    const id = await open(W.guardian, "guardian_step_up");
    await startSession(W.guardian, { id, locale: "ar" }, providers(), CONSOLE);
    await send(D.sessions.at(-1)!, "Approved", { decision: approvedDecision("2012-01-01") });
    const c = await caseRow(id);
    expect(c.status).toBe("needs_review");
    expect(c.reasons).toContain("minor_subject");
  });
});

describe("KYB with key people", () => {
  let parentId: string;
  let parentSession: string;

  const decision = (childStatus: string, ownership = true) => ({
    registry_checks: [
      {
        company: {
          company_name: "Verflow Academy LLC",
          registration_number: "CN-7654321",
          country_code: "ARE",
          registry_status: "active",
          is_from_registry: true,
          fetch_status: "resolved",
          verification_status: "verified",
          ownership: { status: "delivered", direct_ownership_complete: ownership },
        },
      },
    ],
    key_people_checks: [
      {
        submitted: {
          parties: [
            {
              uuid: "party-ubo",
              entity_type: "person",
              name: "Never Stored",
              role: "ubo",
              ownership_percent: 60,
              source: "REGISTRY",
              requires_verification: true,
              is_skipped: false,
              kyc_session_id: `${parentSession}-child`,
              kyc_session_status: childStatus,
            },
            {
              uuid: "party-sec",
              entity_type: "person",
              role: "secretary",
              source: "USER",
              requires_verification: false,
              is_skipped: true,
            },
          ],
        },
      },
    ],
  });

  it("only an owner opens the business case; admins cannot", async () => {
    await expect(
      verification.openCase({ idempotencyKey: idem(), purpose: "business_payouts" }, { authData: W.admin }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    parentId = await open(W.owner, "business_payouts");
    await startSession(
      W.owner,
      { id: parentId, locale: "en", business: { legalName: "Verflow Academy LLC", registrationNumber: "CN-7654321" } },
      providers(),
      CONSOLE,
    );
    parentSession = D.sessions.at(-1)!;
    expect(D.created.at(-1)).toMatchObject({
      workflow_id: "wf-kyb-test",
      vendor_data: W.tenantId,
      expected_details: { company_name: "Verflow Academy LLC", registration_number: "CN-7654321" },
    });
  });

  it("approved by the provider but a key person still verifying → awaiting_user, child case opened", async () => {
    await send(parentSession, "Approved", { business: true, decision: decision("In Progress") });
    const parent = await caseRow(parentId);
    expect(parent.status).toBe("awaiting_user");
    expect(parent.reasons).toContain("linked_persons_pending");
    expect(parent.facts).toMatchObject({ legalName: "Verflow Academy LLC", registrationLast4: "4321" });
    expect(JSON.stringify(parent.facts)).not.toContain("CN-7654321");
    const parties = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.find(VerificationPartyRow, { caseId: parentId as never }),
    );
    expect(parties).toHaveLength(2);
    const ubo = parties.find((p) => p.providerPartyId === "party-ubo")!;
    expect(ubo).toMatchObject({ roles: ["ubo"], ownershipBp: 6000, source: "registry", requiresVerification: true });
    expect(ubo.childCaseId).toBeTruthy();
    expect(JSON.stringify(parties)).not.toContain("Never Stored");
  });

  it("the key person's own check passing settles the parent as verified", async () => {
    await send(`${parentSession}-child`, "Approved", { decision: approvedDecision() });
    const parent = await caseRow(parentId);
    expect(parent.status).toBe("verified");
    expect(parent.reasons).toContain("registry_match");
    const s = await verification.summary({ tenantId: W.tenantId, purpose: "business_payouts" });
    expect(s.summary).toMatchObject({ status: "verified", valid: true });
  });

  it("the business read: owner sees facts + parties, a coach not_found", async () => {
    const w = await verification.getCase({ id: parentId }, { authData: W.owner });
    expect(w.facts?.registrationLast4).toBe("4321");
    expect(w.parties).toHaveLength(2);
    await expect(verification.getCase({ id: parentId }, { authData: W.coach })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("retention, expiry, reconciliation", () => {
  it("a deletion request deletes the evidence at the provider (erasure), audited", async () => {
    const id = await open(W.admin, "tenant_admin");
    await startSession(W.admin, { id, locale: "en" }, providers(), CONSOLE);
    const sessionId = D.sessions.at(-1)!;
    await send(sessionId, "Declined");
    await verification.requestDeletion({ id, idempotencyKey: idem() }, { authData: W.admin });
    expect(await deleteDueEvidence(W.tenantId, resolve)).toBeGreaterThan(0);
    expect(D.deleted).toContain(sessionId);
    const ev = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(VerificationEvidenceRow, { providerRef: sessionId }),
    );
    expect(ev.deletedAt).not.toBeNull();
    expect(ev.privacyErasure).toBe(true);
  });

  it("a verified result past its expiry becomes expired", async () => {
    const id = await open(W.owner, "tenant_admin");
    await startSession(W.owner, { id, locale: "en" }, providers(), CONSOLE);
    await send(D.sessions.at(-1)!, "Approved", { decision: approvedDecision() });
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const c = await em.findOneOrFail(VerificationCaseRow, { id: id as never });
      c.expiresAt = new Date(Date.now() - 1000);
      await em.flush();
    });
    expect(await expireTenant(W.tenantId)).toBeGreaterThan(0);
    expect((await caseRow(id)).status).toBe("expired");
  });

  it("reconciliation fetches the decision of a session whose webhook never came", async () => {
    const coach2 = authAs({
      tenantID: W.tenantId,
      name: "Coach Two",
      grants: [grant("coach", W.rootPath)],
    }) as typeof W.coach;
    const id = await open(coach2, "staff_onboarding");
    await startSession(coach2, { id, locale: "en" }, providers(), CONSOLE);
    const sessionId = D.sessions.at(-1)!;
    D.decisions.set(sessionId, { session_id: sessionId, status: "Approved", ...approvedDecision() });
    expect(await reconcileTenant(W.tenantId, resolve, new Date(Date.now() + 20 * 60_000))).toBeGreaterThan(0);
    expect((await caseRow(id)).status).toBe("verified");
  });

  it("an operator acting as the member under support access can't start or change a check", async () => {
    const id = await open(W.guardian, "guardian_step_up");
    const acting = {
      ...W.guardian,
      actingFor: {
        operatorUserID: "usr_operator",
        operatorName: "Support Operator",
        grantID: "sag_test",
        grantScope: "academy",
        sessionID: "ims_test",
        special: false,
      },
    } as unknown as typeof W.guardian;
    await expect(startSession(acting, { id, locale: "en" }, providers(), CONSOLE)).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("withdrawing consent cancels an open case", async () => {
    // Reuses the guardian's open case, or opens a new one once the earlier one closed.
    const id = await open(W.guardian, "guardian_step_up");
    const w = await verification.withdrawConsent({ id, idempotencyKey: idem() }, { authData: W.guardian });
    expect(w.consented).toBe(false);
    expect(w.deletionRequested).toBe(true);
  });
});
