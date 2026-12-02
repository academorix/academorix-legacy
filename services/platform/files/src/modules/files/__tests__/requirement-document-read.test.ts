import { ACADEMORIX_ROLES } from "@academorix/iam";
import { fromPublicId } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { files, identity, support, tenancy, verification } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { careFiles } from "../../../infra/buckets";
import { onFileUploaded } from "../actions/scan.action";

/*
 * Who may read a `requirement_document` (a licence or verification document), as merged on
 * 52417a197e and ruled by the CTO on 27 Nov: its uploader; the academy's owners and admins once the
 * file is attached to a requirement (tenancy's items, ACA-2165, or verification's register,
 * ACA-2444); Ops only through the owner service's audited signed link. Nobody else: not owner /
 * admin before the attach, not any other role of the academy, not any member of another academy
 * (its owner included, nor the uploader acting there), not an operator through the generic file
 * read. Both generic reads are pinned: the signed download and the status (`mayRead` gates both).
 * Unifying the two requirement systems is ACA-2465 (after the pilot); this only pins the rule.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** The generic read, both ways: the signed download and the status. */
async function reads(who: AuthData, fileId: string) {
  return {
    download: await code(files.downloadUrl({ fileId }, { authData: who })),
    status: await code(files.fileStatus({ fileId }, { authData: who })),
  };
}
const ALLOWED = { download: "ok", status: "ok" };
const REFUSED = { download: "not_found", status: "not_found" };

interface Academy {
  tenantId: string;
  rootPath: string;
  name: string;
  owner: AuthData;
  /** A second owner and an admin: never the uploader. */
  owner2: AuthData;
  admin: AuthData;
}

async function academy(tag: string): Promise<Academy> {
  const name = testSlug(tag);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${name} group`,
    slug: name,
    name,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name: `Test ${role}` });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    name,
    owner: as("owner"),
    owner2: as("owner"),
    admin: as("admin"),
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
    dedupeKey: `rqd:${up.file.id}`,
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

/** A platform operator on the roster (fresh second factor), as the verification tests make one. */
async function operatorWith(capabilities: string[]): Promise<AuthData> {
  const u = await identity.createUser({
    email: `${testSlug("rqdop")}@example.test`,
    name: "Rana Reviewer",
    password: null,
    givenName: "Rana",
    familyName: "Reviewer",
  });
  await support.devAddOperator({ userId: u.userId, capabilities });
  return {
    ...authAs({ tenantID: null, userID: u.userId, name: "Rana Reviewer" }),
    operator: true,
    secondFactor: "totp",
    secondFactorAt: new Date().toISOString(),
  };
}

/** The two owner services that attach a requirement document today (ACA-2465 unifies them later). */
const OWNERS = {
  "verification register (ACA-2444)": async (x: Academy, fileId: string) =>
    (
      await verification.submitRequirement(
        { idempotencyKey: idem(), kind: "trade_licence", fileId, reference: "CN-1234567890" },
        { authData: x.owner },
      )
    ).status as string,
  "tenancy requirement item (ACA-2165)": async (x: Academy, fileId: string) =>
    (
      await tenancy.submitRequirement(
        { idempotencyKey: idem(), key: "trade_licence", fileIds: [fileId] },
        { authData: x.owner },
      )
    ).items.find((i) => i.key === "trade_licence")?.status as string,
} as const;

describe.each(Object.entries(OWNERS))("requirement_document read rule: %s", (_label, attach) => {
  let A: Academy;
  let B: Academy;
  let fileA: string;
  let fileB: string;
  let reviewer: AuthData;

  beforeAll(async () => {
    A = await academy("rqda");
    B = await academy("rqdb");
    reviewer = await operatorWith(["verification_review"]);
    fileA = await cleanUpload(A);
    fileB = await cleanUpload(B);
  });

  it("before the attach: the uploader reads it; another owner or an admin of the academy does not", async () => {
    expect(await reads(A.owner, fileA)).toEqual(ALLOWED);
    expect(await reads(A.owner2, fileA)).toEqual(REFUSED);
    expect(await reads(A.admin, fileA)).toEqual(REFUSED);
  });

  it("after the attach: the uploader, the academy's owners and its admins read it", async () => {
    expect(await attach(A, fileA)).toBe("in_review");
    expect(await attach(B, fileB)).toBe("in_review");
    expect(await reads(A.owner, fileA)).toEqual(ALLOWED);
    expect(await reads(A.owner2, fileA)).toEqual(ALLOWED);
    expect(await reads(A.admin, fileA)).toEqual(ALLOWED);
  });

  it("every other role of the same academy is refused, attached or not", async () => {
    const roles = Object.keys(ACADEMORIX_ROLES);
    expect(roles).toEqual(expect.arrayContaining(["owner", "admin", "coach", "front_desk"]));
    const answers: Record<string, { download: string; status: string }> = {};
    for (const role of roles)
      answers[role] = await reads(
        authAs({ tenantID: A.tenantId, grants: [grant(role, A.rootPath)] }),
        fileA,
      );
    for (const role of roles)
      expect(answers[role], role).toEqual(role === "owner" || role === "admin" ? ALLOWED : REFUSED);
    // A member with no grant at all.
    expect(await reads(authAs({ tenantID: A.tenantId }), fileA)).toEqual(REFUSED);
  });

  it("the uploader rule stands on its own: the uploader keeps reading with a coach grant only", async () => {
    const demoted = authAs({
      tenantID: A.tenantId,
      userID: A.owner.userID,
      grants: [grant("coach", A.rootPath)],
    });
    expect(await reads(demoted, fileA)).toEqual(ALLOWED);
  });

  it("another academy is refused: its owner, its admin, and the uploader acting there", async () => {
    expect(await reads(B.owner, fileA)).toEqual(REFUSED);
    expect(await reads(B.admin, fileA)).toEqual(REFUSED);
    const uploaderInB = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    expect(await reads(uploaderInB, fileA)).toEqual(REFUSED);
    // And the other way: A's owners / admins never read B's attached document.
    expect(await reads(A.owner, fileB)).toEqual(REFUSED);
    expect(await reads(A.admin, fileB)).toEqual(REFUSED);
    expect(await reads(B.owner2, fileB)).toEqual(ALLOWED);
  });

  it("an operator is refused by the generic file read, with or without the academy as tenant", async () => {
    expect(await reads(reviewer, fileA)).toEqual(REFUSED);
    expect(await reads({ ...reviewer, tenantID: A.tenantId }, fileA)).toEqual(REFUSED);
  });
});

describe("requirement_document: Ops read only through the owner service's audited signed link", () => {
  let A: Academy;
  /**
   * The tenancy path gets its own academy: tenancy's `submitRequirement` now goes through
   * verification's register (`registerSubmit`), so the first test's trade licence already puts A
   * "in review" and a second submit on A is refused.
   */
  let T: Academy;
  let reviewer: AuthData;
  let audits: MockInstance<(typeof auditRecorded)["publish"]>;

  beforeAll(async () => {
    A = await academy("rqdo");
    T = await academy("rqdt");
    reviewer = await operatorWith(["verification_review"]);
  });

  afterEach(() => audits?.mockRestore());

  const recorded = (action: string, actor: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.action === action &&
          m.actor.userId === actor &&
          (m.tenantId === A.tenantId || m.tenantId === T.tenantId),
      );

  it("verification (ACA-2444): the 5-minute link is signed, audited as record.viewed and in the operator trail", async () => {
    const fileId = await cleanUpload(A);
    const sent = await verification.submitRequirement(
      { idempotencyKey: idem(), kind: "trade_licence", fileId, reference: "CN-1234567890" },
      { authData: A.owner },
    );
    // The generic read refuses the operator even now the file is attached.
    expect(await code(files.downloadUrl({ fileId }, { authData: reviewer }))).toBe("not_found");
    const before = (await verification.requirementOpenings({ authData: reviewer })).count;
    audits = vi.spyOn(auditRecorded, "publish");
    const link = await verification.openRequirementDocument(
      { id: sent.id, idempotencyKey: idem(), reason: "Checking the licence holder name" },
      { authData: reviewer },
    );
    expect(link.url).toMatch(/^http/);
    expect(Date.parse(link.expiresAt) - Date.now()).toBeLessThanOrEqual(300_000 + 1000);
    const viewed = recorded("record.viewed", reviewer.userID);
    expect(viewed).toHaveLength(1);
    expect(viewed[0]).toMatchObject({
      target: { type: "requirement_document", id: sent.id, label: "trade_licence" },
    });
    expect(viewed[0]!.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "file", after: fileId })]),
    );
    expect(JSON.stringify(viewed[0])).not.toContain(link.url);
    // The operator trail counted the opening.
    expect(link.openingsToday).toBe(before + 1);
    expect((await verification.requirementOpenings({ authData: reviewer })).count).toBe(before + 1);
  });

  it("tenancy (ACA-2165): the Ops item view signs the documents and audits the read", async () => {
    const fileId = await cleanUpload(T);
    await tenancy.submitRequirement(
      { idempotencyKey: idem(), key: "trade_licence", fileIds: [fileId] },
      { authData: T.owner },
    );
    expect(await code(files.downloadUrl({ fileId }, { authData: reviewer }))).toBe("not_found");
    let itemId: string | undefined;
    let cursor: string | undefined;
    do {
      const q = await tenancy.opsRequirementsQueue(
        { key: "trade_licence", search: T.name, limit: 100, ...(cursor ? { cursor } : {}) },
        { authData: reviewer },
      );
      itemId = q.items.find((i) => i.tenantId === T.tenantId)?.itemId;
      cursor = q.nextCursor ?? undefined;
    } while (!itemId && cursor);
    expect(itemId).toBeTruthy();
    audits = vi.spyOn(auditRecorded, "publish");
    const d = await tenancy.opsRequirement({ itemId: itemId! }, { authData: reviewer });
    const doc = d.documents.find((x) => x.fileId === fileId);
    expect(doc?.url).toMatch(/^http/);
    const viewed = recorded("requirement.review_viewed", reviewer.userID);
    expect(viewed).toHaveLength(1);
    expect(viewed[0]).toMatchObject({
      target: { type: "requirement", id: itemId, label: "trade_licence" },
    });
    expect(JSON.stringify(viewed[0])).not.toContain(doc!.url!);
    // Anyone who is not an operator (here the academy's owner) gets not_found from the same view.
    expect(await code(tenancy.opsRequirement({ itemId: itemId! }, { authData: T.owner }))).toBe(
      "not_found",
    );
  });
});
