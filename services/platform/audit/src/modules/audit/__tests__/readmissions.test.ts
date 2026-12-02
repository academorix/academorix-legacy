/**
 * @file readmissions.test.ts
 * @description ACA-2769 k2 ADDITIONS (2): the safeguarding lead's readmission view
 * (`GET /audit/readmissions`). A DSL WITHOUT `audit.view` sees the confirmed and declined returns
 * and nothing else (ids, category, day; no name, label or reason); owner / admin alone (who hold
 * `audit.view`) and front desk are refused; another academy's DSL sees none of them, and asking for
 * one of them by invite id is `not_found`.
 * Runtime: Encore test (audit service, real handler and RLS). Run under the suite lock.
 */
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { audit, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, testSlug } from "../../../../../service-kit/testing";
import { appendAuditEvent } from "../services/chain.service";
import type { AuditRecordedV1 } from "../../../infra/topics";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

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
  return { tenantId: t.tenantId, rootPath: t.rootPath };
}

describe("the safeguarding lead's readmission view (ACA-2769 k2 ADDITIONS (2))", () => {
  let A: { tenantId: string; rootPath: string };
  let B: { tenantId: string; rootPath: string };
  let dslA: AuthData;
  let dslB: AuthData;
  let ownerA: AuthData;
  let adminA: AuthData;
  let frontDeskA: AuthData;
  const confirmedInvite = newPublicId("familyInvite");
  const declinedInvite = newPublicId("familyInvite");
  const staff = newPublicId("user");

  const event = (
    tenant: { tenantId: string; rootPath: string },
    action: string,
    target: AuditRecordedV1["target"],
    changes: AuditRecordedV1["changes"],
  ): AuditRecordedV1 => ({
    version: 1,
    tenantId: tenant.tenantId,
    scopePath: tenant.rootPath,
    dedupeKey: newPublicId("event"),
    requestId: newPublicId("event"),
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
    actor: {
      userId: staff,
      personId: null,
      name: "Fatima Desk",
      role: "front_desk",
      onBehalfOf: null,
    },
    action,
    target,
    changes,
    reason: null,
  });

  const invite = (id: string): AuditRecordedV1["target"] => ({
    type: "family_invite",
    id,
    label: "Mona Nasser",
    athleteId: null,
    eventId: null,
    parent: null,
  });

  beforeAll(async () => {
    A = await academy("rdma");
    B = await academy("rdmb");
    dslA = authAs({ tenantID: A.tenantId, grants: [grant("dsl", A.rootPath)], name: "Dana Lead" });
    dslB = authAs({ tenantID: B.tenantId, grants: [grant("dsl", B.rootPath)], name: "Bilal Lead" });
    ownerA = authAs({ tenantID: A.tenantId, grants: [grant("owner", A.rootPath)], name: "Reem" });
    adminA = authAs({ tenantID: A.tenantId, grants: [grant("admin", A.rootPath)], name: "Aya" });
    frontDeskA = authAs({
      tenantID: A.tenantId,
      grants: [grant("front_desk", A.rootPath)],
      name: "Fatima",
    });
    await appendAuditEvent(
      event(A, "family_invite.readmission_confirmed", invite(confirmedInvite), [
        { field: "status", before: "awaiting_readmission", after: "sent", class: "public" },
        { field: "category", after: "removed", class: "pii" },
      ]),
    );
    await appendAuditEvent(
      event(A, "family_invite.readmission_declined", invite(declinedInvite), [
        { field: "category", after: "account_deleted", class: "pii" },
      ]),
    );
    // Events the view must never show, on the same invites and elsewhere.
    await appendAuditEvent(event(A, "family_invite.revoked", invite(declinedInvite), []));
    await appendAuditEvent(
      event(A, "family_invite.awaiting_readmission", invite(confirmedInvite), []),
    );
    await appendAuditEvent(
      event(
        A,
        "athlete.updated",
        {
          type: "athlete",
          id: "ath_adam",
          label: "Adam",
          athleteId: "ath_adam",
          eventId: null,
          parent: null,
        },
        [{ field: "firstName", before: "Adam", after: "Adem", class: "pii" }],
      ),
    );
    await appendAuditEvent(
      event(
        A,
        "safeguarding_case.raised",
        {
          type: "safeguarding_case",
          id: "sgc_case1",
          label: "SG-2026-001",
          athleteId: "ath_adam",
          eventId: null,
          parent: null,
        },
        [{ field: "category", after: "welfare", class: "special" }],
      ),
    );
  });

  it("a DSL without audit.view sees the confirmed and declined returns and nothing else", async () => {
    const page = await audit.readmissionAudit({}, { authData: dslA });
    expect(page.items.map((i) => [i.inviteId, i.outcome, i.category]).sort()).toEqual(
      [
        [confirmedInvite, "confirmed", "removed"],
        [declinedInvite, "declined", "account_deleted"],
      ].sort(),
    );
    for (const item of page.items) {
      expect(Object.keys(item).sort()).toEqual([
        "actorUserId",
        "category",
        "id",
        "inviteId",
        "on",
        "outcome",
      ]);
      expect(item.actorUserId).toBe(staff);
      expect(item.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(JSON.stringify(page)).not.toMatch(/Mona|Fatima|Adam|SG-2026|welfare|sgc_/);
    // ... and still has no audit.view: the full log stays shut to them.
    expect(await code(audit.auditLog({}, { authData: dslA }))).toBe("permission_denied");
  });

  it("one invite's returns by id", async () => {
    const page = await audit.readmissionAudit({ inviteId: declinedInvite }, { authData: dslA });
    expect(page.items.map((i) => i.outcome)).toEqual(["declined"]);
  });

  it("owner and admin alone (audit.view, no dsl grant) and front desk are refused", async () => {
    for (const who of [ownerA, adminA, frontDeskA])
      expect(await code(audit.readmissionAudit({}, { authData: who }))).toBe("permission_denied");
  });

  it("another academy's DSL sees none of them; one by its id is not_found", async () => {
    const page = await audit.readmissionAudit({}, { authData: dslB });
    expect(page.items.map((i) => i.inviteId)).not.toContain(confirmedInvite);
    expect(page.items.map((i) => i.inviteId)).not.toContain(declinedInvite);
    expect(
      await code(audit.readmissionAudit({ inviteId: confirmedInvite }, { authData: dslB })),
    ).toBe("not_found");
  });
});
