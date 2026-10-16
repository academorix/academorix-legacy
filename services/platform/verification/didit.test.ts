import { describe, expect, it } from "vitest";

import {
  businessFacts,
  businessParties,
  didit,
  diditCanonicalJson,
  diditRawSignature,
  diditV2Signature,
  individualFacts,
  mapDiditRisk,
  mapDiditRole,
  mapDiditStatus,
} from "./providers/didit";

const SECRET = "sentinel-didit-webhook-5f2a9c-never-printed";
const now = new Date("2026-10-16T10:00:00Z");
const ts = Math.floor(now.getTime() / 1000);

const provider = didit(() => ({
  apiKey: undefined,
  webhookSecret: SECRET,
  kycWorkflowId: undefined,
  kybWorkflowId: undefined,
}));

const envelope = (over: Record<string, unknown> = {}) => ({
  event_id: "11111111-2222-4333-8444-555555555555",
  webhook_type: "status.updated",
  timestamp: ts,
  created_at: ts - 5,
  session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  status: "Approved",
  vendor_data: "usr_x",
  metadata: { tenant: "ten_x", case: "vcs_y", attempt: "vat_z" },
  ...over,
});

describe("didit mapping", () => {
  it("maps statuses (Didit's exact labels and the KYB upper-case ones)", () => {
    expect(mapDiditStatus("Approved")?.status).toBe("verified");
    expect(mapDiditStatus("In Review")).toEqual({ status: "needs_review", reason: "manual_review_required" });
    expect(mapDiditStatus("Kyc Expired")).toEqual({ status: "expired", reason: "document_expired" });
    expect(mapDiditStatus("Awaiting User")?.status).toBe("awaiting_user");
    expect(mapDiditStatus("RESUB_REQUESTED")?.status).toBe("awaiting_user");
    expect(mapDiditStatus("NOT_FINISHED")?.status).toBe("in_progress");
    expect(mapDiditStatus("Abandoned")).toEqual({ status: "cancelled", reason: "abandoned" });
    expect(mapDiditStatus("nonsense")).toBeNull();
  });

  it("maps warning risks to reason codes (anti-fraud ones are restricted downstream)", () => {
    expect(mapDiditRisk("DOCUMENT_EXPIRED")).toBe("document_expired");
    expect(mapDiditRisk("LOW_FACE_MATCH_SIMILARITY")).toBe("face_match_failed");
    expect(mapDiditRisk("POSSIBLE_DUPLICATED_USER")).toBe("possible_duplicate");
    expect(mapDiditRisk("SOMETHING_NEW")).toBeNull();
  });

  it("maps key-people roles", () => {
    expect(mapDiditRole("ubo")).toBe("ubo");
    expect(mapDiditRole("authorized_signatory")).toBe("authorized_representative");
    expect(mapDiditRole("non_executive_director")).toBe("director");
    expect(mapDiditRole("investor")).toBe("shareholder");
    expect(mapDiditRole("secretary")).toBe("officer");
  });
});

describe("didit minimization", () => {
  it("keeps document country / type / expiry and adult yes-no; drops name, DOB and number", () => {
    const facts = individualFacts(
      {
        id_verifications: [
          {
            issuing_state: "ARE",
            document_type: "Identity Card",
            document_number: "784-1990-1234567-1",
            first_name: "Jane",
            date_of_birth: "1990-01-01",
            expiration_date: "2028-05-01",
          },
        ],
      },
      now,
    );
    expect(facts).toEqual({
      documentCountry: "ARE",
      documentType: "id_card",
      documentExpiry: "2028-05-01",
      isAdult: true,
    });
    expect(JSON.stringify(facts)).not.toMatch(/Jane|784-1990|1990-01-01/);
    expect(individualFacts({ id_verifications: [{ date_of_birth: "2012-03-04" }] }, now).isAdult).toBe(false);
  });

  it("keeps registry provenance and the last 4 of the registration number only", () => {
    const d = {
      registry_checks: [
        {
          company: {
            company_name: "Elite Sports Academy LLC",
            registration_number: "CN-1234567",
            country_code: "ARE",
            registry_status: "active",
            is_from_registry: true,
            fetch_status: "resolved",
            verification_status: "verified",
            tax_number: "100-SECRET",
            ownership: { status: "delivered", direct_ownership_complete: true },
          },
        },
      ],
      key_people_checks: [
        {
          submitted: {
            parties: [
              {
                uuid: "p1",
                entity_type: "person",
                name: "Alice Chen",
                email: "alice@example.test",
                date_of_birth: "1980-01-01",
                role: "ubo",
                ownership_percent: 35.0,
                source: "USER",
                requires_verification: true,
                is_skipped: false,
                kyc_session_id: "child-1",
                kyc_session_status: "In Progress",
                kyc_session_deleted: false,
              },
            ],
          },
        },
      ],
    };
    const f = businessFacts(d);
    expect(f).toMatchObject({
      legalName: "Elite Sports Academy LLC",
      registrationLast4: "4567",
      registryStatus: "active",
      fromRegistry: true,
      registryVerified: true,
      ownershipComplete: true,
    });
    expect(JSON.stringify(f)).not.toMatch(/CN-1234567|SECRET/);
    const parties = businessParties(d);
    expect(parties).toEqual([
      {
        providerPartyId: "p1",
        entityType: "person",
        roles: ["ubo"],
        ownershipBp: 3500,
        source: "declared",
        requiresVerification: true,
        skipped: false,
        childSessionId: "child-1",
        childStatus: "in_progress",
        childDeleted: false,
      },
    ]);
    expect(JSON.stringify(parties)).not.toMatch(/Alice|alice@|1980/);
  });
});

describe("didit webhook signature", () => {
  it("canonical JSON sorts keys recursively and keeps Unicode", () => {
    expect(diditCanonicalJson({ b: 1, a: { d: "José", c: [2, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[2,{"y":2,"z":1}],"d":"José"},"b":1}',
    );
  });

  it("accepts X-Signature (raw body) and X-Signature-V2 (canonical JSON)", () => {
    const raw = JSON.stringify(envelope());
    const e = provider.verifyWebhook({ "x-signature": diditRawSignature(SECRET, raw) }, raw, now);
    expect(e).toMatchObject({
      eventKey: "11111111-2222-4333-8444-555555555555",
      update: { sessionId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", status: "verified", kind: "individual" },
    });
    expect(e?.update?.occurredAt.getTime()).toBe((ts - 5) * 1000);
    const v2 = provider.verifyWebhook(
      { "x-signature-v2": diditV2Signature(SECRET, JSON.parse(raw)) },
      raw,
      now,
    );
    expect(v2?.update?.status).toBe("verified");
  });

  it("rejects a bad signature, a tampered body, a stale delivery, no secret, and the Simple header", () => {
    const raw = JSON.stringify(envelope());
    const sig = diditRawSignature(SECRET, raw);
    expect(provider.verifyWebhook({ "x-signature": "00" }, raw, now)).toBeNull();
    expect(
      provider.verifyWebhook({ "x-signature": sig }, raw.replace("Approved", "Declined"), now),
    ).toBeNull();
    expect(provider.verifyWebhook({ "x-signature": sig }, raw, new Date(now.getTime() + 600_000))).toBeNull();
    expect(provider.verifyWebhook({}, raw, now)).toBeNull();
    const simple = diditRawSignature(SECRET, `${ts}:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:Approved:status.updated`);
    expect(provider.verifyWebhook({ "x-signature-simple": simple }, raw, now)).toBeNull();
    const unconfigured = didit(() => ({
      apiKey: undefined,
      webhookSecret: undefined,
      kycWorkflowId: undefined,
      kybWorkflowId: undefined,
    }));
    expect(unconfigured.verifyWebhook({ "x-signature": sig }, raw, now)).toBeNull();
  });

  it("non-session events are authenticated but carry no update", () => {
    const raw = JSON.stringify(envelope({ webhook_type: "user.status.updated", session_id: undefined, status: "BLOCKED" }));
    const e = provider.verifyWebhook({ "x-signature": diditRawSignature(SECRET, raw) }, raw, now);
    expect(e?.update).toBeNull();
  });

  it("a KYB event carries the kind, facts and parties", () => {
    const raw = JSON.stringify(
      envelope({
        session_kind: "business",
        business_session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        decision: { registry_checks: [], key_people_checks: [{ submitted: { parties: [] } }] },
      }),
    );
    const e = provider.verifyWebhook({ "x-signature": diditRawSignature(SECRET, raw) }, raw, now);
    expect(e?.update).toMatchObject({ kind: "business", parties: [] });
  });
});

describe("didit API calls", () => {
  it("creates a session with our ids only and deletes with an erasure instruction", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (init.method === "DELETE") return new Response("{}", { status: 404 });
      return new Response(JSON.stringify({ session_id: "s-1", url: "https://verify.didit.me/session/x" }), {
        status: 201,
      });
    }) as unknown as typeof fetch;
    const p = didit(
      () => ({
        apiKey: "sentinel-didit-api-1b2c-never-printed",
        webhookSecret: SECRET,
        kycWorkflowId: "wf-kyc",
        kybWorkflowId: "wf-kyb",
      }),
      fake,
    );
    const s = await p.createSession({
      subjectRef: "usr_1",
      correlation: { tenantId: "ten_1", caseId: "vcs_1", attemptId: "vat_1" },
      locale: "ar",
      returnUrl: null,
    });
    expect(s).toEqual({ sessionId: "s-1", launchUrl: "https://verify.didit.me/session/x" });
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      workflow_id: "wf-kyc",
      vendor_data: "usr_1",
      language: "ar",
      metadata: { tenant: "ten_1", case: "vcs_1", attempt: "vat_1" },
    });
    expect(calls[0]!.url).toBe("https://verification.didit.me/v3/session/");
    expect(
      await p.deleteEvidence({ providerRef: "s-1", erasure: true, instructionId: "vev_1" }),
    ).toBe("gone");
    expect(JSON.parse(String(calls[1]!.init.body))).toMatchObject({
      deletion_instruction: "privacy_erasure",
      retain_face_embeddings: false,
    });
  });

  it("refuses to create a session when not configured", async () => {
    await expect(
      provider.createSession({
        subjectRef: "usr_1",
        correlation: { tenantId: "ten_1", caseId: "vcs_1", attemptId: "vat_1" },
        locale: "en",
        returnUrl: null,
      }),
    ).rejects.toMatchObject({ name: "DiditNotConfiguredError" });
  });
});
