import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  files,
  iam,
  accounts as identity,
  notifications,
  support,
  tenancy,
  verification,
} from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../../../../audit/src/infra/topics";
import { careFiles } from "../../../../../../../files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../../../files/src/modules/files/actions/scan.action";
import { RequirementDecisionRow, RequirementRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { DOCUMENT_LINK_CACHE_CONTROL } from "../../../verification/actions/requirements.action";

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

/** The refusal as `<encore code>/<stable code>`. */
const stableCode = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: { fields?: { field: string; message: string }[] } };
    const stable = err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message;
    return `${err.code}/${stable ?? "-"}`;
  }
};

interface Academy {
  tenantId: string;
  rootPath: string;
  rootScopeId: string;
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
    rootScopeId: t.rootScopeId,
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

  it("sending needs settings.tenant.edit at the academy's root: an admin of one node only is refused", async () => {
    const nodeAdmin = authAs({
      tenantID: A.tenantId,
      grants: [grant("admin", `${A.rootPath}.branch_one`)],
    });
    expect(
      await stableCode(
        verification.submitRequirement(
          { idempotencyKey: idem(), kind: "proof_of_address", fileId: await cleanUpload(A) },
          { authData: nodeAdmin },
        ),
      ),
    ).toBe("permission_denied/missing_permission");
    expect(
      await code(
        verification.submitRequirement(
          { idempotencyKey: idem(), kind: "proof_of_address", fileId: await cleanUpload(A) },
          { authData: A.coach },
        ),
      ),
    ).toBe("permission_denied");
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
      { id: reqA, idempotencyKey: idem(), reason: REASON },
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
    // The answer carries a credential: no browser, proxy or phone cache keeps it.
    expect(link.cacheControl).toBe(DOCUMENT_LINK_CACHE_CONTROL);
    expect(link.cacheControl).toMatch(/no-store/);
    expect(link.cacheControl).toMatch(/no-cache/);
  });

  it("opening needs a typed reason without the reference; nothing is signed or recorded otherwise", async () => {
    const since = new Date(Date.now() - 1000).toISOString();
    const who = await operatorWith(["verification_review"]);
    const audits = vi.spyOn(auditRecorded, "publish");
    const signs = vi.spyOn(files, "ownedFileUrl");
    try {
      // Missing, too short, and one that carries the reference (any case or separators).
      for (const reason of ["", "why"])
        expect(
          await code(
            verification.openRequirementDocument(
              { id: reqA, idempotencyKey: idem(), reason },
              { authData: who },
            ),
          ),
        ).toBe("invalid_argument");
      for (const reason of [
        `Checking ${LICENCE} against the registry`,
        "Checking cn 9876/543210 against the registry",
      ])
        expect(
          await stableCode(
            verification.openRequirementDocument(
              { id: reqA, idempotencyKey: idem(), reason },
              { authData: who },
            ),
          ),
        ).toBe("invalid_argument/verification_reason_contains_reference");
      expect(signs).not.toHaveBeenCalled();
      expect(audits.mock.calls.filter(([m]) => m.target.id === reqA)).toHaveLength(0);
      expect(
        (
          await support.operatorActionCount(
            { action: "requirement.document_opened", since },
            { authData: who },
          )
        ).count,
      ).toBe(0);
      // With a good reason the opening is recorded: who, the requirement, its kind and the
      // reason; never the link, the reference, the file name or its contents.
      const link = await verification.openRequirementDocument(
        { id: reqA, idempotencyKey: idem(), reason: REASON },
        { authData: who },
      );
      const record = audits.mock.calls
        .map(([m]) => m)
        .find((m) => m.action === "record.viewed" && m.target.id === reqA);
      expect(record?.actor.userId).toBe(who.userID);
      expect(record?.tenantId).toBe(A.tenantId);
      expect(record?.target).toMatchObject({
        type: "requirement_document",
        id: reqA,
        label: "trade_licence",
      });
      expect(record?.reason).toBe(REASON);
      expect(record?.changes?.map((c) => c.field)).toEqual(["file"]);
      const kept = JSON.stringify(record);
      expect(kept).not.toContain(link.url);
      expect(kept).not.toContain(LICENCE);
      expect(kept).not.toContain("trade-licence.pdf");
      expect(kept).not.toContain("12345");
      expect(
        (
          await support.operatorActionCount(
            { action: "requirement.document_opened", since },
            { authData: who },
          )
        ).count,
      ).toBe(1);
    } finally {
      audits.mockRestore();
      signs.mockRestore();
    }
  });

  it("opening needs step-up: a factor proved at sign-in is refused, nothing recorded or signed", async () => {
    const stale = await operatorWith(["verification_review"], false);
    const since = new Date(Date.now() - 1000).toISOString();
    const audits = vi.spyOn(auditRecorded, "publish");
    const signs = vi.spyOn(files, "ownedFileUrl");
    try {
      expect(
        await code(
          verification.openRequirementDocument(
            { id: reqA, idempotencyKey: idem(), reason: REASON },
            { authData: stale },
          ),
        ),
      ).toBe("permission_denied");
      // No capability, or an academy member: the route does not exist for them.
      for (const who of [await operatorWith(["support"]), A.owner])
        expect(
          await code(
            verification.openRequirementDocument(
              { id: reqA, idempotencyKey: idem(), reason: REASON },
              { authData: who },
            ),
          ),
        ).toBe("not_found");
      expect(signs).not.toHaveBeenCalled();
      expect(audits.mock.calls.filter(([m]) => m.target.id === reqA)).toHaveLength(0);
      expect(
        (
          await support.operatorActionCount(
            { action: "requirement.document_opened", since },
            { authData: stale },
          )
        ).count,
      ).toBe(0);
      // The same reviewer, having just proved a factor, opens it.
      const fresh = { ...stale, secondFactorAt: new Date().toISOString() };
      const link = await verification.openRequirementDocument(
        { id: reqA, idempotencyKey: idem(), reason: REASON },
        { authData: fresh },
      );
      expect(link.url).toMatch(/^http/);
      expect(signs).toHaveBeenCalledTimes(1);
    } finally {
      audits.mockRestore();
      signs.mockRestore();
    }
  });

  it("the reveal's audit record names who revealed which requirement's reference, and why", async () => {
    const who = await operatorWith(["verification_review"]);
    expect(
      await code(
        verification.revealRequirementReference(
          { id: reqA, idempotencyKey: idem(), reason: REASON },
          { authData: await operatorWith(["support"]) },
        ),
      ),
    ).toBe("not_found");
    const audits = vi.spyOn(auditRecorded, "publish");
    try {
      await verification.revealRequirementReference(
        { id: reqA, idempotencyKey: idem(), reason: REASON },
        { authData: who },
      );
      const record = audits.mock.calls
        .map(([m]) => m)
        .find((m) => m.action === "requirement.reference_revealed" && m.target.id === reqA);
      expect(record?.actor.userId).toBe(who.userID);
      expect(record?.target).toMatchObject({
        type: "requirement",
        id: reqA,
        label: "trade_licence",
      });
      expect(record?.tenantId).toBe(A.tenantId);
      expect(record?.reason).toBe(REASON);
      expect(record?.changes).toEqual([
        { field: "reference", after: "revealed", class: "internal" },
      ]);
      expect(JSON.stringify(record)).not.toContain(LICENCE);
    } finally {
      audits.mockRestore();
    }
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

  it("a reason that carries the reference is refused: nothing audited, trailed or returned", async () => {
    const CARRIES = "invalid_argument/verification_reason_contains_reference";
    // A reviewer of its own, so the trail count below is this test's alone.
    const who = await operatorWith(["verification_review"]);
    const since = new Date(Date.now() - 1000).toISOString();
    const trailOf = async (action: string) =>
      (await support.operatorActionCount({ action, since }, { authData: who })).count;
    const trail = () => trailOf("requirement.reference_revealed");
    const history = async () =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.count(RequirementDecisionRow, { requirementId: reqA as never }),
      );
    const historyBefore = await history();
    const audits = vi.spyOn(auditRecorded, "publish");
    const ours = () => audits.mock.calls.map(([m]) => m).filter((m) => m.target.id === reqA);
    try {
      for (const reason of [
        // the exact reference
        `Checking ${LICENCE} against the registry`,
        // spaced, dashed, slashed and dotted variants
        "Checking CN 9876 543 210 against the registry",
        "Checking CN-98-76-54-32-10 against the registry",
        "Checking cn/9876.543210 against the registry",
        // another case
        "Checking cn-9876543210 against the registry",
        "CN9876543210",
      ]) {
        const refused = await stableCode(
          verification.revealRequirementReference(
            { id: reqA, idempotencyKey: idem(), reason },
            { authData: who },
          ),
        );
        expect(refused, reason).toBe(CARRIES);
      }
      // A decision's reason is held to the same rule, refused before the state moves.
      expect(
        await stableCode(
          verification.decideRequirementReview(
            {
              id: reqA,
              idempotencyKey: idem(),
              action: "escalate",
              reason: `Escalating, licence ${LICENCE.toLowerCase()} looks wrong`,
            },
            { authData: who },
          ),
        ),
      ).toBe(CARRIES);
      // So is the reason the academy reads on a rejection or a request to send again.
      for (const action of ["reject", "request_reupload"])
        expect(
          await stableCode(
            verification.decideRequirementReview(
              {
                id: reqA,
                idempotencyKey: idem(),
                action,
                reason: REASON,
                academyReason: "The licence number CN 9876-543210 does not match the document",
              },
              { authData: who },
            ),
          ),
        ).toBe(CARRIES);
      expect(ours()).toHaveLength(0);
      expect(await trail()).toBe(0);
      expect(await trailOf("requirement.review_reject")).toBe(0);
      expect(await trailOf("requirement.review_request_reupload")).toBe(0);
      expect(await trailOf("requirement.review_escalate")).toBe(0);
      expect(await history()).toBe(historyBefore);
      const review = await verification.requirementReview({ id: reqA }, { authData: who });
      expect(review.state).toBe("submitted");

      // A normal reason (a part of the number is not the number) passes: audited and trailed once.
      const ok = await verification.revealRequirementReference(
        {
          id: reqA,
          idempotencyKey: idem(),
          reason: "Registry check, ends 3210 on the masked view",
        },
        { authData: who },
      );
      expect(ok.reference).toBe(LICENCE);
      // (The review read above is audited too, as `requirement.review_viewed`.)
      expect(
        ours()
          .map((m) => m.action)
          .filter((x) => x !== "requirement.review_viewed"),
      ).toEqual(["requirement.reference_revealed"]);
      expect(JSON.stringify(ours())).not.toContain(LICENCE);
      expect(await trail()).toBe(1);
    } finally {
      audits.mockRestore();
    }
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

  describe("asking an academy for a document", () => {
    // Real grants (iam rows): the notice goes to the academy's owners and admins as iam has them.
    const admin = newPublicId("user");
    const coach = newPublicId("user");
    const ASK_REASON = "Stripe needs the trade licence before payouts";

    beforeAll(async () => {
      for (const [userId, role] of [
        [admin, "admin"],
        [coach, "coach"],
      ] as const) {
        await identity.addMembership({
          userId,
          tenantId: B.tenantId,
          personas: [],
          requireVerified: false,
        });
        await iam.createGrant(
          { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: B.rootScopeId },
          { authData: B.owner },
        );
      }
    });

    const ask = (who: AuthData, over: Record<string, unknown> = {}) =>
      verification.askRequirement(
        {
          idempotencyKey: idem(),
          id: B.tenantId,
          kind: "proof_of_address",
          reason: ASK_REASON,
          ...over,
        } as never,
        { authData: who },
      );

    const inbox = async (userId: string, requirementId: string) =>
      (
        await notifications.notifications(
          { category: "account" },
          { authData: authAs({ tenantID: B.tenantId, userID: userId, name: "Staff" }) },
        )
      ).items.filter((n) => n.data.requirementId === requirementId);

    it("the gate: no capability or an academy member is not_found; a stale factor is refused", async () => {
      for (const who of [await operatorWith(null), await operatorWith(["support"]), B.owner])
        expect(await code(ask(who))).toBe("not_found");
      expect(await code(ask(await operatorWith(["verification_review"], false)))).toBe(
        "permission_denied",
      );
    });

    it("needs a reason, a known kind and an academy id", async () => {
      expect(await code(ask(reviewer, { reason: "why" }))).toBe("invalid_argument");
      expect(await code(ask(reviewer, { kind: "passport" }))).toBe("invalid_argument");
      expect(await code(ask(reviewer, { requester: "someone" }))).toBe("invalid_argument");
      expect(await code(ask(reviewer, { id: "usr_not_an_academy" }))).toBe("invalid_argument");
      expect(await code(ask(reviewer, { id: newPublicId("tenant") }))).toBe("not_found");
    });

    it("opens the requirement as asked; the academy sees it and answers it", async () => {
      const asked = await ask(reviewer);
      expect(asked).toMatchObject({
        tenantId: B.tenantId,
        kind: "proof_of_address",
        requester: "stripe",
        state: "asked",
        hasDocument: false,
        academySees: { status: "asked", reason: null },
      });
      expect(asked.history.map((h) => [h.action, h.actorKind, h.stateAfter])).toEqual([
        ["ask", "reviewer", "asked"],
      ]);
      // Not in the reviewers' queue until the academy sends something.
      const queue = await verification.requirementQueue({ limit: 100 }, { authData: reviewer });
      expect(queue.items.map((i) => i.id)).not.toContain(asked.id);
      // The academy reads it, without the reviewer's reason; another academy doesn't.
      const mine = (await verification.listRequirements({ authData: B.owner })).items.find(
        (i) => i.id === asked.id,
      );
      expect(mine).toMatchObject({ status: "asked", reason: null, hasDocument: false });
      expect(JSON.stringify(mine)).not.toContain(ASK_REASON);
      expect(
        (await verification.listRequirements({ authData: A.owner })).items.map((i) => i.id),
      ).not.toContain(asked.id);
      // Asking again for the same kind and requester while it is open is refused.
      expect(await code(ask(reviewer))).toBe("failed_precondition");
      // The academy's upload answers the asked requirement (the same id), now waiting for review.
      const sent = await verification.submitRequirement(
        { idempotencyKey: idem(), kind: "proof_of_address", fileId: await cleanUpload(B) },
        { authData: B.owner },
      );
      expect(sent).toMatchObject({ id: asked.id, status: "in_review", hasDocument: true });
      const review = await verification.requirementReview({ id: asked.id }, { authData: reviewer });
      expect(review.history.map((h) => h.action)).toEqual(["ask", "submit"]);
    });

    it("tells the owners and admins the kind only; never the reason; not a coach", async () => {
      const asked = await ask(reviewer, { kind: "background_check" });
      const mine = await inbox(admin, asked.id);
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        kind: "requirement_requested",
        title: "Document needed: background check",
      });
      expect(mine[0]!.data).toMatchObject({ requirementId: asked.id, kind: "background_check" });
      expect(JSON.stringify(mine[0])).not.toContain(ASK_REASON);
      expect(await inbox(coach, asked.id)).toHaveLength(0);
    });

    it("is idempotent: the same key asks once", async () => {
      const key = idem();
      const once = await verification.askRequirement(
        {
          idempotencyKey: key,
          id: B.tenantId,
          kind: "trade_licence",
          reason: ASK_REASON,
        } as never,
        { authData: reviewer },
      );
      const twice = await verification.askRequirement(
        {
          idempotencyKey: key,
          id: B.tenantId,
          kind: "trade_licence",
          reason: ASK_REASON,
        } as never,
        { authData: reviewer },
      );
      expect(twice.id).toBe(once.id);
      const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
        em.count(RequirementRow, { kind: "trade_licence", state: "asked" }),
      );
      expect(rows).toBe(1);
    });
  });

  it("the history is append-only", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute("UPDATE requirement_decisions SET action = 'approve'"),
      ),
    ).rejects.toThrow(/append-only/);
  });
});
