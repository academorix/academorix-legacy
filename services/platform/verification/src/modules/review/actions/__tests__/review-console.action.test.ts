import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, settings, support, tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../../lib/testing";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationReviewRow,
} from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";

/*
 * Manual review console (backlog 17.5): least-privilege reviewer gate (Operator Flag + second
 * factor + `verification_review`), audited decisions with reason codes, append-only history,
 * restricted codes hidden from the subject, and the subject's one appeal.
 */
/** ACA-704: staff checks are each academy's choice, off by default; these academies turn them on. */
async function staffChecksOn(tenantID: string, rootPath: string): Promise<void> {
  await settings.putValue(
    {
      idempotencyKey: idem(),
      scope: "tenant",
      key: "verification.kyc.childContactStaff",
      value: true,
    },
    { authData: authAs({ tenantID, grants: [grant("owner", rootPath)] }) },
  );
}

async function coachIn(prefix: string): Promise<AuthData> {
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
  await staffChecksOn(t.tenantId, t.rootPath);
  const u = await identity.createUser({
    email: `${testSlug("ver")}@example.test`,
    name: "Coach Carter",
    password: null,
    givenName: "Coach",
    familyName: "Carter",
  });
  return authAs({
    tenantID: t.tenantId,
    userID: u.userId,
    name: "Coach Carter",
    grants: [grant("coach", t.rootPath)],
  });
}

async function operatorWith(capabilities: string[] | null, factor = true): Promise<AuthData> {
  const u = await identity.createUser({
    email: `${testSlug("rev")}@example.test`,
    name: "Rana Reviewer",
    password: null,
    givenName: "Rana",
    familyName: "Reviewer",
  });
  if (capabilities) await support.devAddOperator({ userId: u.userId, capabilities });
  return {
    ...authAs({ tenantID: null, userID: u.userId, name: "Rana Reviewer" }),
    operator: true,
    secondFactor: factor ? "totp" : null,
    // Proved just now: a decision needs a fresh second factor (lib/operator-authority.ts).
    secondFactorAt: factor ? new Date().toISOString() : null,
  };
}

async function setStatus(a: AuthData, id: string, status: string): Promise<void> {
  await withTenant(await getOrm(), a, async (em) => {
    const c = await em.findOneOrFail(VerificationCaseRow, { id: id as never });
    c.status = status;
    await em.flush();
  });
}

describe("verification review console", () => {
  let A: AuthData;
  let B: AuthData;
  let reviewer: AuthData;
  let caseA: string;

  beforeAll(async () => {
    A = await coachIn("reva");
    B = await coachIn("revb");
    reviewer = await operatorWith(["verification_review"]);
    caseA = (
      await verification.openCase(
        { idempotencyKey: idem(), purpose: "staff_onboarding" },
        { authData: A },
      )
    ).id;
    await setStatus(A, caseA, "needs_review");
  });

  it("the gate: no roster entry or only `support` is not_found; no second factor is denied", async () => {
    for (const who of [await operatorWith(null), await operatorWith(["support"]), A])
      await expect(verification.reviewQueue({}, { authData: who })).rejects.toMatchObject({
        code: "not_found",
      });
    await expect(
      verification.reviewQueue(
        {},
        { authData: await operatorWith(["verification_review"], false) },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("the queue lists the case across academies with ids and codes only", async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await verification.reviewQueue({ cursor, limit: 100 }, { authData: reviewer });
      seen.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toContain(caseA);
  });

  it("usage (17.7 cost view): sessions per month × provider × kind, reviewers only", async () => {
    await withTenant(await getOrm(), A, async (em) => {
      em.create(VerificationAttemptRow, {
        id: newPublicId("verificationAttempt") as never,
        tenantId: A.tenantID as never,
        caseId: caseA as never,
        attemptNo: 1,
        provider: "didit",
        providerSessionId: `usage-${idem()}`,
        result: null,
        reason: null,
        createdAt: new Date(),
        completedAt: null,
      });
      await em.flush();
    });
    const month = new Date().toISOString().slice(0, 7);
    const { items } = await verification.reviewUsage({ authData: reviewer });
    const row = items.find(
      (r) => r.month === month && r.provider === "didit" && r.kind === "individual",
    );
    expect(row?.sessions).toBeGreaterThanOrEqual(1);
    expect(Object.keys(row ?? {}).sort()).toEqual(["kind", "month", "provider", "sessions"]);
    await expect(verification.reviewUsage({ authData: A })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("a reason code must fit the action", async () => {
    await expect(
      verification.decideCase(
        { id: caseA, idempotencyKey: idem(), action: "approve", reasonCode: "suspected_fraud" },
        { authData: reviewer },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("reject with a restricted code: the subject sees no reason, then appeals once", async () => {
    const decided = await verification.decideCase(
      {
        id: caseA,
        idempotencyKey: idem(),
        action: "reject",
        reasonCode: "suspected_fraud",
        notes: "selfie does not match the document",
      },
      { authData: reviewer },
    );
    expect(decided.status).toBe("rejected");
    expect(decided.decisions.at(-1)).toMatchObject({ action: "reject", actorKind: "reviewer" });

    const mine = await verification.getCase({ id: caseA }, { authData: A });
    expect(mine).toMatchObject({ status: "rejected", reason: null });

    await expect(
      verification.appealCase({ id: caseA, idempotencyKey: idem() }, { authData: B }),
    ).rejects.toMatchObject({ code: "not_found" });
    const appealed = await verification.appealCase(
      { id: caseA, idempotencyKey: idem() },
      { authData: A },
    );
    expect(appealed.status).toBe("needs_review");

    const approved = await verification.decideCase(
      { id: caseA, idempotencyKey: idem(), action: "approve", reasonCode: "appeal_upheld" },
      { authData: reviewer },
    );
    expect(approved.status).toBe("verified");
    expect(approved.decisions.map((d) => d.action)).toEqual(["reject", "appeal", "approve"]);
    await expect(
      verification.appealCase({ id: caseA, idempotencyKey: idem() }, { authData: A }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("decisions are append-only", async () => {
    await expect(
      withTenant(await getOrm(), A, (em) =>
        em.nativeUpdate(VerificationReviewRow, { caseId: caseA as never }, { notes: "edited" }),
      ),
    ).rejects.toThrow(/append-only/);
  });

  it("a resubmission reopens the case with one more attempt", async () => {
    const c = (
      await verification.openCase(
        { idempotencyKey: idem(), purpose: "staff_onboarding" },
        { authData: B },
      )
    ).id;
    await setStatus(B, c, "needs_review");
    const before = await verification.getCase({ id: c }, { authData: B });
    await verification.decideCase(
      {
        id: c,
        idempotencyKey: idem(),
        action: "request_resubmission",
        reasonCode: "document_unreadable",
      },
      { authData: reviewer },
    );
    const after = await verification.getCase({ id: c }, { authData: B });
    expect(after).toMatchObject({ status: "not_started", reason: "document_unreadable" });
    expect(after.attemptsLeft).toBe(before.attemptsLeft + 1);
  });

  it("a reviewer cannot decide their own case", async () => {
    // The reviewer is also a member of academy A here.
    const self = {
      ...reviewer,
      tenantID: A.tenantID,
      grants: A.grants,
      grantedPaths: A.grantedPaths,
    };
    const own = (
      await verification.openCase(
        { idempotencyKey: idem(), purpose: "staff_onboarding" },
        { authData: self },
      )
    ).id;
    await setStatus(A, own, "needs_review");
    await expect(
      verification.decideCase(
        { id: own, idempotencyKey: idem(), action: "approve", reasonCode: "documents_consistent" },
        { authData: reviewer },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});
