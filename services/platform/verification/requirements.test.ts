import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, identity, support, tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { careFiles } from "../files/bucket";
import { onFileUploaded } from "../files/scan";
import { RequirementDecisionRow, RequirementRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The academy requirement register (ACA-2444): tenancy isolation of both tables, an academy never
 * reads another academy's requirements, the 5-minute document link (audited, in the operator
 * trail, counted in "Your openings today"), the reveal (step-up + reason, never the value in the
 * record), and every decision path: approve, send again, reject (its reason reaches the academy)
 * and escalate (the senior queue).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

interface Academy {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  coach: AuthData;
}

async function academy(tag: string): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
    coach: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }),
  };
}

/** A clean `requirement_document` upload of the owner's (the scan verdict applied in-process). */
async function cleanUpload(x: Academy): Promise<string> {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "requirement_document",
      name: "trade-licence.pdf",
      mime: "application/pdf",
      sizeBytes: 5,
    },
    { authData: x.owner },
  );
  const key = `${fromPublicId("tenant", x.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "application/pdf" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: x.owner });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: x.tenantId,
    fileId: up.file.id,
    purpose: "requirement_document",
    ownerId: null,
    mime: "application/pdf",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

async function operatorWith(capabilities: string[] | null, fresh = true): Promise<AuthData> {
  const u = await identity.createUser({
    email: `${testSlug("rqr")}@example.test`,
    name: "Rana Reviewer",
    password: null,
    givenName: "Rana",
    familyName: "Reviewer",
  });
  if (capabilities) await support.devAddOperator({ userId: u.userId, capabilities });
  return {
    ...authAs({ tenantID: null, userID: u.userId, name: "Rana Reviewer" }),
    operator: true,
    secondFactor: "totp",
    // Proved just now (step-up) unless `fresh` is false: proved at sign-in, an hour ago.
    secondFactorAt: new Date(Date.now() - (fresh ? 0 : 60 * 60 * 1000)).toISOString(),
  };
}

const REASON = "Checking the licence against the registry";
const LICENCE = "CN-9876543210";

describe("requirement register", () => {
  let A: Academy;
  let B: Academy;
  let reviewer: AuthData;
  let reqA: string;

  beforeAll(async () => {
    A = await academy("rqa");
    B = await academy("rqb");
    reviewer = await operatorWith(["verification_review"]);
    const sent = await verification.submitRequirement(
      {
        idempotencyKey: idem(),
        kind: "trade_licence",
        fileId: await cleanUpload(A),
        reference: LICENCE,
      },
      { authData: A.owner },
    );
    reqA = sent.id;
  });

  it("the academy sees its own requirement, masked, in review", async () => {
    const { items } = await verification.listRequirements({ authData: A.owner });
    const mine = items.find((i) => i.id === reqA)!;
    expect(mine).toMatchObject({
      kind: "trade_licence",
      requester: "academorix",
      status: "in_review",
      reason: null,
      referenceMasked: "•••• 3210",
      hasDocument: true,
    });
    expect(JSON.stringify(items)).not.toContain(LICENCE);
  });

  it("isolation: academy B lists none of A's; a coach is refused; RLS is fail-closed", async () => {
    const { items } = await verification.listRequirements({ authData: B.owner });
    expect(items.map((i) => i.id)).not.toContain(reqA);
    expect(await code(verification.listRequirements({ authData: A.coach }))).toBe(
      "permission_denied",
    );
    const orm = await getOrm();
    const seen = await withTenant(orm, { tenantID: B.tenantId }, async (em) => ({
      rows: await em.count(RequirementRow, { id: reqA as never }),
      history: await em.count(RequirementDecisionRow, { requirementId: reqA as never }),
    }));
    expect(seen).toEqual({ rows: 0, history: 0 });
    const raw = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM requirements"),
    );
    expect(raw[0]!.n).toBeGreaterThan(0);
  });

  it("B cannot send into A's requirement or attach A's file", async () => {
    const fileA = await cleanUpload(A);
    expect(
      await code(
        verification.submitRequirement(
          { idempotencyKey: idem(), kind: "proof_of_address", fileId: fileA },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("a second send while one waits is refused", async () => {
    expect(
      await code(
        verification.submitRequirement(
          { idempotencyKey: idem(), kind: "trade_licence", fileId: await cleanUpload(A) },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("the gate: no capability is not_found, the academy is not_found", async () => {
    for (const who of [await operatorWith(null), await operatorWith(["support"]), A.owner])
      expect(await code(verification.requirementQueue({}, { authData: who }))).toBe("not_found");
  });

  it("the queue lists it across academies with the masked reference only", async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await verification.requirementQueue(
        { cursor, limit: 100 },
        { authData: reviewer },
      );
      seen.push(...page.items.map((i) => i.id));
      expect(JSON.stringify(page)).not.toContain(LICENCE);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toContain(reqA);
  });

  it("opening signs a link that expires within 5 minutes and counts today's openings", async () => {
    const before = (await verification.requirementOpenings({ authData: reviewer })).count;
    const t0 = Date.now();
    const link = await verification.openRequirementDocument(
      { id: reqA, idempotencyKey: idem() },
      { authData: reviewer },
    );
    expect(link.url).toMatch(/^http/);
    const ttl = Date.parse(link.expiresAt) - t0;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(300_000 + 1000);
    expect(link.openingsToday).toBe(before + 1);
    expect((await verification.requirementOpenings({ authData: reviewer })).count).toBe(before + 1);
    // Another reviewer's count is their own.
    const other = await operatorWith(["verification_review"]);
    expect((await verification.requirementOpenings({ authData: other })).count).toBe(0);
  });

  it("reveal needs step-up and a reason, and returns the value once", async () => {
    const stale = await operatorWith(["verification_review"], false);
    expect(
      await code(
        verification.revealRequirementReference(
          { id: reqA, idempotencyKey: idem(), reason: REASON },
          { authData: stale },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        verification.revealRequirementReference(
          { id: reqA, idempotencyKey: idem(), reason: "why" },
          { authData: reviewer },
        ),
      ),
    ).toBe("invalid_argument");
    const r = await verification.revealRequirementReference(
      { id: reqA, idempotencyKey: idem(), reason: REASON },
      { authData: reviewer },
    );
    expect(r.reference).toBe(LICENCE);
  });

  it("reject needs the academy's reason, and the academy reads it", async () => {
    expect(
      await code(
        verification.decideRequirementReview(
          { id: reqA, idempotencyKey: idem(), action: "reject", reason: REASON },
          { authData: reviewer },
        ),
      ),
    ).toBe("invalid_argument");
    const after = await verification.decideRequirementReview(
      {
        id: reqA,
        idempotencyKey: idem(),
        action: "reject",
        reason: REASON,
        academyReason: "The licence on the document has expired.",
      },
      { authData: reviewer },
    );
    expect(after.state).toBe("rejected");
    expect(after.academySees).toEqual({
      status: "rejected",
      reason: "The licence on the document has expired.",
    });
    const mine = (await verification.listRequirements({ authData: A.owner })).items.find(
      (i) => i.id === reqA,
    )!;
    expect(mine).toMatchObject({
      status: "rejected",
      reason: "The licence on the document has expired.",
    });
    // The operator's reason stays with reviewers.
    expect(JSON.stringify(mine)).not.toContain(REASON);
  });

  it("send again → request_reupload → approve, with the history kept", async () => {
    await verification.submitRequirement(
      { idempotencyKey: idem(), kind: "trade_licence", fileId: await cleanUpload(A) },
      { authData: A.owner },
    );
    const asked = await verification.decideRequirementReview(
      {
        id: reqA,
        idempotencyKey: idem(),
        action: "request_reupload",
        reason: REASON,
        academyReason: "Please send all pages of the licence.",
      },
      { authData: reviewer },
    );
    expect(asked.academySees.status).toBe("reupload_requested");
    await verification.submitRequirement(
      { idempotencyKey: idem(), kind: "trade_licence", fileId: await cleanUpload(A) },
      { authData: A.owner },
    );
    const done = await verification.decideRequirementReview(
      { id: reqA, idempotencyKey: idem(), action: "approve", reason: REASON },
      { authData: reviewer },
    );
    expect(done.state).toBe("approved");
    expect(done.academySees).toEqual({ status: "approved", reason: null });
    expect(done.history.map((h) => h.action)).toEqual([
      "submit",
      "reject",
      "submit",
      "request_reupload",
      "submit",
      "approve",
    ]);
    expect(
      await code(
        verification.decideRequirementReview(
          { id: reqA, idempotencyKey: idem(), action: "approve", reason: REASON },
          { authData: reviewer },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("decisions need step-up", async () => {
    const stale = await operatorWith(["verification_review"], false);
    expect(
      await code(
        verification.decideRequirementReview(
          { id: reqA, idempotencyKey: idem(), action: "approve", reason: REASON },
          { authData: stale },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("escalate moves the item to the senior queue; the academy still reads in review", async () => {
    const sent = await verification.submitRequirement(
      {
        idempotencyKey: idem(),
        kind: "sms_sender_letter",
        fileId: await cleanUpload(B),
      },
      { authData: B.owner },
    );
    expect(sent.requester).toBe("telecom_regulator");
    const up = await verification.decideRequirementReview(
      { id: sent.id, idempotencyKey: idem(), action: "escalate", reason: REASON },
      { authData: reviewer },
    );
    expect(up).toMatchObject({ state: "escalated", escalated: true });
    expect(up.academySees.status).toBe("in_review");
    const senior: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await verification.requirementQueue(
        { cursor, limit: 100, escalated: true },
        { authData: reviewer },
      );
      senior.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(senior).toContain(sent.id);
  });

  it("the Decided view lists decisions newest first with ids and kinds only", async () => {
    const page = await verification.decidedRequirements({ limit: 100 }, { authData: reviewer });
    expect(page.total).toBeGreaterThanOrEqual(3);
    const ours = page.items.filter((i) => i.requirementId === reqA).map((i) => i.action);
    expect(ours.slice(0, 3)).toEqual(["approve", "request_reupload", "reject"]);
    for (const i of page.items)
      expect(Object.keys(i).sort()).toEqual([
        "action",
        "actorUserId",
        "decidedAt",
        "decisionId",
        "kind",
        "requester",
        "requirementId",
        "tenantId",
      ]);
    expect(JSON.stringify(page)).not.toContain(LICENCE);
  });

  it("the history is append-only", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute("UPDATE requirement_decisions SET action = 'approve'"),
      ),
    ).rejects.toThrow(/append-only/);
  });
});
