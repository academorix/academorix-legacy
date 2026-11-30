import { isAuditAction } from "@academorix/audit";
import { describe, expect, it } from "vitest";

import {
  aggregateKyb,
  badgeOf,
  CASE_STATUSES,
  canTransition,
  evaluatePolicy,
  kybRequiredRoles,
  missingRequiredRoles,
  POLICY_VERSION,
  returnUrlAllowed,
} from "../../../verification/functions/domain.function";
import {
  diditKyb,
  diditKyc,
  diditSignature,
  mapDiditRole,
  mapDiditStatus,
  parseDiditKybPeople,
  ProviderSetupError,
} from "../../drivers/didit.driver";
import { DEFAULT_VERIFICATION_POLICY } from "../policy.function";

describe("KYB aggregation", () => {
  const req = (status: Parameters<typeof aggregateKyb>[2][number]["status"]) => ({
    required: true,
    status,
  });
  it("follows the entity until the provider verifies it", () => {
    expect(aggregateKyb("needs_review", "manual_review_required", [req(null)])).toEqual({
      status: "needs_review",
      reason: "manual_review_required",
    });
    expect(aggregateKyb("rejected", null, [req("verified")]).status).toBe("rejected");
  });
  it("waits for required people, ignores optional ones, and sends a failed person to review", () => {
    expect(aggregateKyb("verified", null, [req("verified"), req("in_progress")])).toEqual({
      status: "in_progress",
      reason: "linked_persons_pending",
    });
    expect(aggregateKyb("verified", null, [req(null)]).reason).toBe("linked_persons_pending");
    expect(
      aggregateKyb("verified", null, [req("verified"), { required: false, status: null }]),
    ).toEqual({ status: "verified", reason: null });
    expect(aggregateKyb("verified", null, [req("rejected"), req("verified")])).toEqual({
      status: "needs_review",
      reason: "manual_review_required",
    });
  });
  it("a linked person's case is policy-required", () => {
    expect(
      evaluatePolicy({
        purpose: "business_payouts",
        roles: [],
        subjectIsMinor: false,
        country: null,
      }),
    ).toMatchObject({ allowed: true });
  });
});

describe("didit KYB session", () => {
  it("uses the KYB workflow and fails closed without it", async () => {
    let sent: { workflow_id?: string } = {};
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ session_id: "s1", url: "https://x.test/s1" }));
    }) as unknown as typeof fetch;
    const creds = {
      apiKey: "test-only-key",
      webhookSecret: undefined,
      kycWorkflowId: "wf-kyc",
      kybWorkflowId: "wf-kyb",
    };
    const input = { correlation: "ten_x:vcs_y", locale: "en", returnUrl: null };
    await expect(diditKyb(() => creds, fetchFn).createSession(input)).resolves.toEqual({
      sessionId: "s1",
      launchUrl: "https://x.test/s1",
    });
    expect(sent.workflow_id).toBe("wf-kyb");
    await expect(
      diditKyb(() => ({ ...creds, kybWorkflowId: undefined }), fetchFn).createSession(input),
    ).rejects.toThrow(ProviderSetupError);
  });

  it("tells a set-up fault from an outage (backlog S8)", async () => {
    const input = { correlation: "ten_x:vcs_y", locale: "en", returnUrl: null };
    const creds = {
      apiKey: "test-only-key",
      webhookSecret: undefined,
      kycWorkflowId: "wf-kyc",
      kybWorkflowId: "wf-kyb",
    };
    const answering = (status: number) =>
      (async () => new Response("{}", { status })) as unknown as typeof fetch;
    // No key, no workflow, or Didit refusing the key / workflow: this environment's set-up.
    await expect(
      diditKyc(() => ({ ...creds, apiKey: undefined }), answering(200)).createSession(input),
    ).rejects.toThrow(ProviderSetupError);
    for (const status of [400, 401, 403, 404])
      await expect(diditKyb(() => creds, answering(status)).createSession(input)).rejects.toThrow(
        ProviderSetupError,
      );
    // Rate limit and server errors are an outage, not a set-up fault.
    for (const status of [429, 500, 503]) {
      const e = await diditKyc(() => creds, answering(status))
        .createSession(input)
        .catch((x: unknown) => x);
      expect(e).toBeInstanceOf(Error);
      expect(e).not.toBeInstanceOf(ProviderSetupError);
    }
  });
});

describe("policy engine", () => {
  const base = {
    purpose: "staff_onboarding",
    roles: ["coach"],
    subjectIsMinor: false,
    country: "AE",
  } as const;
  const staffOn = { ...DEFAULT_VERIFICATION_POLICY, childContactStaff: true };
  it("checks staff who work with children only where the academy turned it on (ACA-704)", () => {
    expect(evaluatePolicy(base)).toEqual({
      allowed: false,
      version: POLICY_VERSION,
      code: "not_required",
    });
    expect(evaluatePolicy(base, staffOn)).toEqual({ allowed: true, version: POLICY_VERSION });
  });
  it("never asks a minor, even where every check is on", () => {
    expect(evaluatePolicy({ ...base, subjectIsMinor: true }, staffOn)).toMatchObject({
      allowed: false,
      code: "minor_subject",
    });
  });
  it("starts checks only in a country that is on: UAE at launch, Saudi Arabia off", () => {
    expect(evaluatePolicy({ ...base, country: "SA" }, staffOn)).toMatchObject({ code: "country" });
    expect(evaluatePolicy({ ...base, country: "FR" }, staffOn)).toMatchObject({ code: "country" });
    expect(evaluatePolicy({ ...base, country: null }, staffOn)).toMatchObject({ allowed: true });
    const saOn = { ...staffOn, countries: ["AE", "SA"] as const };
    expect(evaluatePolicy({ ...base, country: "SA" }, saOn)).toMatchObject({ allowed: true });
    const none = { ...staffOn, countries: [] };
    expect(evaluatePolicy({ ...base, country: null }, none)).toMatchObject({ code: "country" });
  });
  it("checks the academy owner while the owner is a KYC subject, not an admin", () => {
    const owner = { ...base, purpose: "tenant_admin", roles: ["owner"] } as const;
    expect(evaluatePolicy(owner)).toMatchObject({ allowed: true });
    expect(evaluatePolicy({ ...owner, roles: ["admin"] })).toMatchObject({ code: "not_required" });
    const noOwner = { ...DEFAULT_VERIFICATION_POLICY, subjects: ["signatory"] as const };
    expect(evaluatePolicy(owner, noOwner)).toMatchObject({ code: "not_required" });
  });
  it("never asks a minor", () => {
    expect(evaluatePolicy({ ...base, subjectIsMinor: true })).toMatchObject({
      allowed: false,
      code: "minor_subject",
    });
  });
  it("does not require it for a plain member or the wrong purpose", () => {
    expect(evaluatePolicy({ ...base, roles: ["parent"] })).toMatchObject({ code: "not_required" });
    expect(evaluatePolicy({ ...base, purpose: "tenant_admin" })).toMatchObject({
      code: "not_required",
    });
  });
});

describe("status transitions", () => {
  it("only moves forward and never leaves a terminal status", () => {
    expect(canTransition("session_created", "in_progress")).toBe(true);
    expect(canTransition("in_progress", "session_created")).toBe(false);
    expect(canTransition("needs_review", "verified")).toBe(true);
    expect(canTransition("verified", "rejected")).toBe(false);
    expect(canTransition("in_progress", "in_progress")).toBe(false);
    expect(canTransition("in_progress", "provider_error")).toBe(false);
  });
});

describe("didit adapter", () => {
  const secret = "test-only-secret";
  const provider = diditKyc(() => ({
    apiKey: undefined,
    webhookSecret: secret,
    kycWorkflowId: undefined,
  }));
  const now = new Date("2026-10-16T10:00:00Z");
  const ts = Math.floor(now.getTime() / 1000);
  const body = (status: string) =>
    JSON.stringify({
      session_id: "s1",
      status,
      webhook_type: "status.updated",
      vendor_data: "ten_x:vcs_y",
      timestamp: ts,
    });
  const sig = (status: string) =>
    diditSignature(secret, {
      session_id: "s1",
      status,
      webhook_type: "status.updated",
      timestamp: ts,
    });

  it("maps provider statuses to ours", () => {
    expect(mapDiditStatus("Approved")?.status).toBe("verified");
    expect(mapDiditStatus("In Review")?.reason).toBe("manual_review_required");
    expect(mapDiditStatus("nonsense")).toBeNull();
  });
  it("accepts a correctly signed event", () => {
    const e = provider.verifyWebhook(
      { "x-signature-simple": sig("Approved") },
      body("Approved"),
      now,
    );
    expect(e).toMatchObject({ sessionId: "s1", status: "verified", correlation: "ten_x:vcs_y" });
  });
  it("rejects a bad signature, a tampered body, a stale timestamp and a missing header", () => {
    expect(
      provider.verifyWebhook({ "x-signature-simple": "00" }, body("Approved"), now),
    ).toBeNull();
    expect(
      provider.verifyWebhook({ "x-signature-simple": sig("Declined") }, body("Approved"), now),
    ).toBeNull();
    expect(
      provider.verifyWebhook(
        { "x-signature-simple": sig("Approved") },
        body("Approved"),
        new Date(now.getTime() + 600_000),
      ),
    ).toBeNull();
    expect(provider.verifyWebhook({}, body("Approved"), now)).toBeNull();
  });
});

describe("audit catalogue", () => {
  it("knows every status a case can move to", () => {
    const reachable = CASE_STATUSES.filter((s) => canTransition("not_started", s));
    expect(reachable.filter((s) => !isAuditAction(`verification_case.${s}`))).toEqual([]);
  });
});

describe("didit evidence deletion", () => {
  const calls: { url: string; method?: string }[] = [];
  const fakeFetch = (status: number) =>
    (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method });
      return new Response(null, { status });
    }) as unknown as typeof fetch;
  const creds = () => ({
    apiKey: "test-only-key",
    webhookSecret: undefined,
    kycWorkflowId: undefined,
  });

  it("deletes the session's evidence and treats a missing session as done", async () => {
    await expect(diditKyc(creds, fakeFetch(200)).deleteEvidence("s 1")).resolves.toBe("deleted");
    expect(calls.at(-1)).toEqual({
      url: "https://verification.didit.me/v2/session/s%201/delete/",
      method: "DELETE",
    });
    await expect(diditKyc(creds, fakeFetch(404)).deleteEvidence("s1")).resolves.toBe("not_found");
  });
  it("throws on a provider failure so the sweep retries", async () => {
    await expect(diditKyc(creds, fakeFetch(500)).deleteEvidence("s1")).rejects.toThrow(/500/);
  });
});

describe("verified badge", () => {
  const now = new Date("2026-10-17T00:00:00Z");
  const d = (s: string) => new Date(s);
  it("is the latest unexpired verified case", () => {
    expect(
      badgeOf(
        [
          { status: "verified", verifiedAt: d("2026-01-01"), expiresAt: null },
          { status: "verified", verifiedAt: d("2026-05-01"), expiresAt: d("2027-01-01") },
          { status: "rejected", verifiedAt: null, expiresAt: null },
        ],
        now,
      ),
    ).toEqual(d("2026-05-01"));
  });
  it("ignores expired and unfinished cases", () => {
    expect(
      badgeOf(
        [
          { status: "verified", verifiedAt: d("2025-01-01"), expiresAt: d("2026-01-01") },
          { status: "in_progress", verifiedAt: null, expiresAt: null },
        ],
        now,
      ),
    ).toBeNull();
  });
});

describe("returnUrlAllowed (ACA-262)", () => {
  it("takes https anywhere and loopback http only outside production", () => {
    expect(returnUrlAllowed("https://app.academorix.test/me", true)).toBe(true);
    expect(returnUrlAllowed("http://localhost:3000/me", false)).toBe(true);
    expect(returnUrlAllowed("http://127.0.0.1:3000/me", false)).toBe(true);
    expect(returnUrlAllowed("http://localhost:3000/me", true)).toBe(false);
    expect(returnUrlAllowed("http://evil.test/me", false)).toBe(false);
    expect(returnUrlAllowed("http://localhost.evil.test/me", false)).toBe(false);
    expect(returnUrlAllowed("javascript:alert(1)", false)).toBe(false);
    expect(returnUrlAllowed("not a url", false)).toBe(false);
  });
});

describe("KYB people from the provider's result", () => {
  const body = JSON.stringify({
    session_id: "s1",
    decision: {
      key_people: [
        { id: "p1", full_name: "Una Owner", email: "Una@Example.test", roles: ["UBO", "Director"] },
        { full_name: "Ravi Doc", role: "Authorised signatory", source: "document" },
        { full_name: "No Role", roles: ["janitor"] },
      ],
    },
  });

  it("maps provider role words to ours", () => {
    expect(mapDiditRole("Ultimate beneficial owner")).toBe("ubo");
    expect(mapDiditRole("Company secretary")).toBe("officer");
    expect(mapDiditRole("janitor")).toBeNull();
  });

  it("keeps only an opaque ref, the role and the source; drops names", () => {
    const people = parseDiditKybPeople("sentinel-kyb-0a1b-never-printed", body);
    expect(people.map((p) => [p.role, p.source])).toEqual([
      ["ubo", "registry"],
      ["director", "registry"],
      ["authorized_representative", "document"],
    ]);
    expect(people[0]!.email).toBe("una@example.test");
    expect(JSON.stringify(people)).not.toContain("Una Owner");
    expect(people[0]!.ref).toBe(people[1]!.ref);
    expect(people[0]!.ref).toMatch(/^[0-9a-f]{32}$/);
  });

  it("ignores bodies without people", () => {
    expect(parseDiditKybPeople("s", "not json")).toEqual([]);
    expect(parseDiditKybPeople("s", JSON.stringify({ decision: {} }))).toEqual([]);
  });
});

describe("KYB required roles with no member", () => {
  it("names the required roles no member holds yet", () => {
    expect(
      missingRequiredRoles([
        { role: "authorized_representative", hasSubject: true },
        { role: "ubo", hasSubject: false },
        { role: "director", hasSubject: true },
      ]),
    ).toEqual(["ubo"]);
    expect(missingRequiredRoles([])).toEqual(["authorized_representative", "ubo"]);
  });
  it("requires signatories and payout beneficiaries while the policy names them (ACA-704)", () => {
    expect(kybRequiredRoles()).toEqual(["authorized_representative", "ubo"]);
    const p = { ...DEFAULT_VERIFICATION_POLICY, subjects: ["payout_beneficiary"] as const };
    expect(kybRequiredRoles(p)).toEqual(["ubo"]);
    expect(missingRequiredRoles([], kybRequiredRoles(p))).toEqual(["ubo"]);
  });
});
