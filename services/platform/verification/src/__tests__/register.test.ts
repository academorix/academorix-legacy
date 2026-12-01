import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, identity, support, tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../service-kit/testing";
import { careFiles } from "../../../files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../files/src/modules/files/actions/scan.action";
import { getOrm } from "../database/orm";
import { onRegisterAccountErased } from "../modules/verification/actions/register";
import {
  reconcileRegister,
  type LegacyItem,
  type RegisterRowFacts,
} from "../modules/verification/actions/register-domain";

/*
 * The one requirements register (ACA-2586), end to end: the academy's side, the Ops queue of ACA-2165, the
 * ACA-2444 routes, the KYB case, the move from tenancy and the before / after count. Encore test: written
 * with the code, run by the Encore suite.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return typeof e === "object" && e !== null && "code" in e && typeof e.code === "string"
      ? e.code
      : String(e);
  }
};

interface Academy {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  coach: AuthData;
}

async function academy(tag: string, businessType = "academy"): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType,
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
      name: "document.pdf",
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

/**
 * A platform operator on the review roster with a second factor proved just now: the ACA-2444 board's
 * routes take it as is, and the internal Ops routes (which the support service gates) need only the flag.
 */
async function operator(): Promise<AuthData> {
  const u = await identity.createUser({
    email: `${testSlug("rgo")}@example.test`,
    name: "Rana Reviewer",
    password: null,
    givenName: "Rana",
    familyName: "Reviewer",
  });
  await support.devAddOperator({ userId: u.userId, capabilities: ["verification_review"] });
  return {
    ...authAs({ tenantID: null, userID: u.userId, name: "Rana Reviewer" }),
    operator: true,
    secondFactor: "totp",
    secondFactorAt: new Date().toISOString(),
  };
}

const send = (x: Academy, kind: string, over: { numberLast4?: string; text?: string } = {}) =>
  cleanUpload(x).then((fileId) =>
    verification.registerSubmit(
      { idempotencyKey: idem(), kind, fileIds: [fileId], ...over },
      { authData: x.owner },
    ),
  );

/** The one element a list must hold: a test fails with the missing thing named, never on a non-null assertion. */
function the<T>(found: T | undefined, what: string): T {
  if (found === undefined) throw new Error(`expected ${what}`);
  return found;
}

describe("the one requirements register", () => {
  let A: Academy;
  let B: Academy;
  let ops: AuthData;

  beforeAll(async () => {
    A = await academy("rga");
    B = await academy("rgb");
    ops = await operator();
  });

  it("an owner sends an identity: it waits for review with its last four, never the whole number", async () => {
    const sent = await send(A, "owner_identity", { numberLast4: "4321" });
    expect(sent.item).toMatchObject({
      kind: "owner_identity",
      requester: "academorix",
      state: "submitted",
      status: "in_review",
      numberLast4: "4321",
      attempt: 1,
    });
    const { items } = await verification.registerItems({ authData: A.owner });
    const mine = items.filter((i) => i.kind === "owner_identity");
    expect(mine).toHaveLength(1);
    expect(JSON.stringify(items)).not.toMatch(/\d{5,}/);
  });

  it("the SMS sender name is text only: it goes to review with no document, and a bad name is refused", async () => {
    const D = await academy("rgd");
    expect(
      await code(
        verification.registerSubmit(
          { idempotencyKey: idem(), kind: "sms_sender_name", text: "1x" },
          { authData: D.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const sent = await verification.registerSubmit(
      { idempotencyKey: idem(), kind: "sms_sender_name", text: "OryxFC" },
      { authData: D.owner },
    );
    expect(sent).toMatchObject({
      documents: 0,
      item: { kind: "sms_sender_name", status: "in_review", text: "OryxFC", attempt: 1 },
    });
    // The Requirements centre's front door sends the same item the same way.
    const E = await academy("rge");
    const page = await tenancy.submitRequirement(
      { key: "sms_sender_name", idempotencyKey: idem(), text: "OryxFC" },
      { authData: E.owner },
    );
    expect(page.items.find((i) => i.key === "sms_sender_name")).toMatchObject({
      status: "in_review",
    });
  });

  it("a second send while it waits is refused; a coach cannot send; B never sees A's rows", async () => {
    expect(await code(send(A, "owner_identity", { numberLast4: "4321" }))).toBe(
      "failed_precondition",
    );
    expect(await code(send({ ...A, owner: A.coach }, "trade_licence"))).toBe("permission_denied");
    const { items } = await verification.registerItems({ authData: B.owner });
    expect(items.filter((i) => i.kind !== "business_verification")).toEqual([]);
  });

  it("the Requirements centre and the ACA-2444 route are one register: a licence is one item, a request is another", async () => {
    const licence = await verification.submitRequirement(
      {
        idempotencyKey: idem(),
        kind: "trade_licence",
        fileId: await cleanUpload(A),
        reference: "CN-9876543210",
      },
      { authData: A.owner },
    );
    await verification.submitRequirement(
      {
        idempotencyKey: idem(),
        kind: "proof_of_address",
        requester: "stripe",
        fileId: await cleanUpload(A),
      },
      { authData: A.owner },
    );
    const page = await tenancy.getRequirements({ authData: A.owner });
    const lic = page.items.filter((i) => i.key === "trade_licence");
    expect(lic).toHaveLength(1);
    expect(lic[0]).toMatchObject({ status: "in_review", fileCount: 1 });
    expect(page.requests.map((r) => r.kind)).toEqual(["proof_of_address"]);
    // One current row per identity, and nothing counted in both lists.
    const { items } = await verification.registerItems({ authData: A.owner });
    expect(items.filter((i) => i.id === licence.id)).toHaveLength(1);
    const keys = items.map((i) => `${i.kind}|${i.requester}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("the Ops queue lists the items by key; the 2444 board decides the same row; the centre follows", async () => {
    const q = await verification.opsRegisterQueue({ key: "trade_licence" }, { authData: ops });
    const row = the(
      q.items.find((i) => i.tenantId === A.tenantId),
      "A's trade licence in the queue",
    );
    expect(row).toMatchObject({ key: "trade_licence", status: "in_review" });
    // The ACA-2444 board decides the row (its route: roster, step-up, a typed reason)...
    const decided = await verification.decideRequirementReview(
      {
        id: row.itemId,
        idempotencyKey: idem(),
        action: "approve",
        reason: "The licence matches the registry entry",
      },
      { authData: ops },
    );
    expect(decided.state).toBe("approved");
    // ...and the Ops queue of ACA-2165 shows the same row as done: one register, one decision.
    const done = await verification.opsRegisterQueue(
      { key: "trade_licence", status: "done" },
      { authData: ops },
    );
    expect(done.items.some((i) => i.itemId === row.itemId)).toBe(true);
    const page = await tenancy.getRequirements({ authData: A.owner });
    expect(page.items.find((i) => i.key === "trade_licence")?.status).toBe("done");
  });

  it("verified follows the register: the last verification item approved verifies the academy", async () => {
    const q = await verification.opsRegisterQueue({ key: "owner_identity" }, { authData: ops });
    const row = the(
      q.items.find((i) => i.tenantId === A.tenantId),
      "A's owner identity in the queue",
    );
    expect((await tenancy.getRequirements({ authData: A.owner })).verified).toBe(false);
    await verification.opsRegisterDecide(
      { itemId: row.itemId, decision: "approve" },
      { authData: ops },
    );
    const page = await tenancy.getRequirements({ authData: A.owner });
    expect(page.verified).toBe(true);
    expect(page.verifiedAt).not.toBeNull();
  });

  it("asking again needs a reason the academy reads; an approved item cannot be sent again", async () => {
    const C = await academy("rgc");
    const sent = await send(C, "trade_licence");
    expect(
      await code(
        verification.opsRegisterDecide(
          { itemId: sent.item.id, decision: "ask_again" },
          { authData: ops },
        ),
      ),
    ).toBe("invalid_argument");
    await verification.opsRegisterDecide(
      { itemId: sent.item.id, decision: "ask_again", reason: "Send every page of the licence" },
      { authData: ops },
    );
    const page = await tenancy.getRequirements({ authData: C.owner });
    expect(page.items.find((i) => i.key === "trade_licence")).toMatchObject({
      status: "changes_requested",
      reason: "Send every page of the licence",
    });
    await verification.registerSubmit(
      { idempotencyKey: idem(), kind: "trade_licence", fileIds: [await cleanUpload(C)] },
      { authData: C.owner },
    );
    await verification.opsRegisterDecide(
      { itemId: sent.item.id, decision: "approve" },
      { authData: ops },
    );
    expect(await code(send(C, "trade_licence"))).toBe("failed_precondition");
  });

  it("the Ops routes are for an operator only; a member gets not_found", async () => {
    expect(await code(verification.opsRegisterQueue({}, { authData: A.owner }))).toBe("not_found");
    expect(await code(verification.registerLedger({ authData: A.owner }))).toBe("not_found");
  });

  it("the business check is a row of the register: the gate and the centre read the same word", async () => {
    const D = await academy("rgd");
    expect((await verification.businessVerified({ authData: D.owner })).verified).toBe(false);
    await verification.openBusinessCase({ idempotencyKey: idem() }, { authData: D.owner });
    const before = await verification.registerItems({ authData: D.owner });
    expect(before.items.find((i) => i.kind === "business_verification")).toMatchObject({
      state: "asked",
      status: "todo",
    });
    await withTenant(await getOrm(), { tenantID: D.tenantId }, (em) =>
      em.execute(
        `UPDATE verification_cases SET status = 'verified', verified_at = now()
          WHERE tenant_id = ?::uuid AND subject_kind = 'organization'`,
        [fromPublicId("tenant", D.tenantId)],
      ),
    );
    expect((await verification.businessVerified({ authData: D.owner })).verified).toBe(true);
    const after = await verification.registerItems({ authData: D.owner });
    expect(after.items.find((i) => i.kind === "business_verification")?.status).toBe("done");
    const page = await tenancy.getRequirements({ authData: D.owner });
    expect(page.items.find((i) => i.key === "business_verification")?.status).toBe("done");
  });

  it("an account's erasure removes what the member sent and puts a waiting row back to the academy", async () => {
    const E = await academy("rge");
    await send(E, "owner_identity", { numberLast4: "9876" });
    await onRegisterAccountErased({ version: 1, userId: E.owner.userID });
    const { items } = await verification.registerItems({ authData: E.owner });
    const row = the(
      items.find((i) => i.kind === "owner_identity"),
      "the owner identity row",
    );
    expect(row).toMatchObject({ state: "asked", fileIds: [], numberLast4: null, text: null });
  });

  describe("the move from the old ACA-2165 register", () => {
    const legacy = (key: string, over: Partial<LegacyItem> = {}): LegacyItem => {
      const id = newPublicId("requirementItem");
      const member = newPublicId("user");
      return {
        id,
        key,
        status: "in_review",
        fileIds: [newPublicId("file")],
        numberLast4: null,
        text: null,
        submittedBy: member,
        submittedAt: "2026-11-20T10:00:00.000Z",
        decidedBy: null,
        decidedAt: null,
        decisionReason: null,
        attempt: 1,
        updatedAt: "2026-11-20T10:00:00.000Z",
        reviews: [
          {
            id: newPublicId("requirementReview"),
            attempt: 1,
            action: "submitted",
            actorUserId: member,
            reason: null,
            at: "2026-11-20T10:00:00.000Z",
          },
        ],
        ...over,
      };
    };

    it("hands the items over once: adopted, then existing; the empty one is skipped", async () => {
      const F = await academy("rgf");
      const coach = legacy("coach_identity", { numberLast4: "1234" });
      const empty = legacy("sms_sender_name", {
        status: "todo",
        fileIds: [],
        attempt: 0,
        submittedBy: null,
        submittedAt: null,
        reviews: [],
      });
      const first = await verification.registerAdopt(
        { rootPath: F.rootPath, items: [coach, empty] },
        { authData: F.owner },
      );
      expect(first).toEqual({ adopted: 1, existing: 0, skippedEmpty: 1, supersededRows: 0 });
      const again = await verification.registerAdopt(
        { rootPath: F.rootPath, items: [coach, empty] },
        { authData: F.owner },
      );
      expect(again).toEqual({ adopted: 0, existing: 1, skippedEmpty: 1, supersededRows: 0 });
      const { items } = await verification.registerItems({ authData: F.owner });
      expect(items.filter((i) => i.kind === "coach_identity")).toHaveLength(1);
      expect(items.find((i) => i.kind === "coach_identity")).toMatchObject({
        status: "in_review",
        numberLast4: "1234",
        attempt: 1,
        fileIds: coach.fileIds,
      });
    });

    it("a trade licence both registers held becomes one current row, and the before / after count balances", async () => {
      const G = await academy("rgg");
      const held = await verification.submitRequirement(
        { idempotencyKey: idem(), kind: "trade_licence", fileId: await cleanUpload(G) },
        { authData: G.owner },
      );
      const old = legacy("trade_licence", {
        updatedAt: "2099-01-01T00:00:00.000Z",
        status: "done",
      });
      const out = await verification.registerAdopt(
        { rootPath: G.rootPath, items: [old] },
        { authData: G.owner },
      );
      expect(out).toMatchObject({ adopted: 1, supersededRows: 1 });
      const { items } = await verification.registerItems({ authData: G.owner });
      expect(items.filter((i) => i.kind === "trade_licence")).toHaveLength(1);
      expect(items.find((i) => i.kind === "trade_licence")?.status).toBe("done");

      // Before / after: the legacy rows against the register's rows of this academy.
      const rows = await withTenant(await getOrm(), { tenantID: G.tenantId }, (em) =>
        em.execute<
          {
            id: string;
            kind: string;
            requester: string;
            is_current: boolean;
            legacy_source: string | null;
            legacy_id: string | null;
          }[]
        >(
          `SELECT id::text AS id, kind, requester, is_current, legacy_source, legacy_id
             FROM requirements WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", G.tenantId)],
        ),
      );
      const facts: RegisterRowFacts[] = rows.flatMap((r) =>
        r.kind === "trade_licence" && r.requester === "academorix"
          ? [
              {
                id: toPublicId("requirement", r.id),
                tenantId: G.tenantId,
                kind: "trade_licence" as const,
                requester: "academorix" as const,
                isCurrent: r.is_current,
                legacySource: r.legacy_source === "tenancy_item" ? ("tenancy_item" as const) : null,
                legacyId: r.legacy_id,
              },
            ]
          : [],
      );
      const result = reconcileRegister(
        {
          tenancyItems: [{ ...old, tenantId: G.tenantId }],
          documents: [
            { id: held.id, tenantId: G.tenantId, kind: "trade_licence", requester: "academorix" },
          ],
          kybCases: [],
        },
        facts,
      );
      expect(result).toMatchObject({ lost: [], unexpected: [], doubleCounted: [], balanced: true });
    });

    it("the ledger shows no double count", async () => {
      const ledger = await verification.registerLedger({ authData: ops });
      expect(ledger.doubleCounted).toBe(0);
      expect(ledger.current).toBeLessThanOrEqual(ledger.rows);
    });
  });
});
