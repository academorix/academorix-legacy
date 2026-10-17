import { isAuditAction } from "@academorix/audit";
import { describe, expect, it } from "vitest";

import { badgeOf, CASE_STATUSES, canTransition, evaluatePolicy, POLICY_VERSION } from "./domain";
import { diditKyc, diditSignature, mapDiditStatus } from "./providers/didit";

describe("policy engine", () => {
  const base = {
    purpose: "staff_onboarding",
    roles: ["coach"],
    subjectIsMinor: false,
    country: "AE",
  } as const;
  it("requires a check for staff roles, with the policy version", () => {
    expect(evaluatePolicy(base)).toEqual({ allowed: true, version: POLICY_VERSION });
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
