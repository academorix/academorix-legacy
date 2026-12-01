import { stableCodeIn } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { files, iam, accounts as identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { careFiles } from "../../../../../../files/src/modules/files/services/bucket.service";
import { FileRow } from "../../../../../../files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../../files/src/database/orm";
import { getOrm } from "../../../database/orm";
import { _staffPhotoReuseFault, REUSE_CONSENT_VERSION } from "../actions/staff-photo-reuse.action";
import { onStaffPhotoAccountErased } from "../actions/staff-photos.action";

/*
 * ACA-1473: a staff member reuses their own approved photo from academy A in academy B. Only the
 * person starts it (a reviewer or an admin can't, for anyone), it needs their consent, it lands in B
 * as a WAITING photo for B's review, A's row is untouched, nothing links the copies, and erasing
 * either copy leaves the other as it is. Tests written for box-green (encore test).
 *
 * CTO ruling 28 Nov: the yes counts only for the wording in force (`consentVersion`), the consent
 * row is written before the copy, and a failed consent, copy or audit leaves nothing in B. The
 * photos are real bytes in the bucket, so the real copy, consent and erasure paths run.
 */

/** A real 1×1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const as = (a: AuthData) => ({ authData: a });

async function fail(p: Promise<unknown>): Promise<{ code: string; stable?: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return { code: err.code ?? String(e), stable: stableCodeIn(err.details) };
  }
  return { code: "ok" };
}

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia",
  });
  return { ...t, owner, name: `${tag} academy` };
}
type Academy = Awaited<ReturnType<typeof academy>>;

async function member(t: Academy, role: string, name: string, userId = newPublicId("user")) {
  await identity.addMembership({
    userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: t.rootScopeId },
    as(t.owner),
  );
  return {
    userId,
    auth: authAs({ tenantID: t.tenantId, userID: userId, grants: [grant(role, t.rootPath)], name }),
  };
}

async function markClean(who: AuthData, id: string) {
  await withTenant(await filesOrm(), who, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: id as never });
    row.status = "clean";
    row.variants = ["256", "1024"];
  });
}

/** The stored object key of a file. */
const objectKeyOf = async (who: AuthData, id: string) =>
  withTenant(await filesOrm(), who, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: id as never });
    return row.objectKey;
  });

/** A clean staff photo of `who`'s, its bytes (a real PNG) in the bucket like a finished upload. */
async function upload(who: AuthData): Promise<string> {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "staff_official_photo",
      name: "me.png",
      mime: "image/png",
      sizeBytes: PNG.length,
    },
    as(who),
  );
  await careFiles.upload(await objectKeyOf(who, r.file.id), PNG, { contentType: "image/png" });
  await markClean(who, r.file.id);
  return r.file.id;
}

/** An approved photo for `who` in `t`, approved by `reviewer`. */
async function approvedPhoto(who: AuthData, reviewer: AuthData) {
  const id = await upload(who);
  const mine = await tenancy.submitMyStaffPhoto({ idempotencyKey: idem(), fileId: id }, as(who));
  await tenancy.reviewStaffPhoto(
    { idempotencyKey: idem(), staffId: mine.staffId!, pendingFileId: id, decision: "approve" },
    as(reviewer),
  );
  return { fileId: id, staffId: mine.staffId! };
}

const rowOf = async (t: Academy, staffId: string) =>
  withTenant(await getOrm(), { tenantID: t.tenantId }, async (em) => {
    const [r] = await em.execute<
      { approved_file_id: string | null; pending_file_id: string | null; version: number }[]
    >(
      `SELECT approved_file_id::text, pending_file_id::text, version FROM staff_official_photos
        WHERE staff_id = ?::uuid`,
      [fromPublicId("staff", staffId)],
    );
    return r ?? null;
  });

/** The staff photo files `userId` uploaded in `t` (a copy is one of them). */
const photoFiles = async (t: Academy, userId: string) =>
  withTenant(await filesOrm(), { tenantID: t.tenantId }, async (em) =>
    (await em.find(FileRow, { uploadedBy: userId as never, purpose: "staff_official_photo" })).map(
      (f) => f.id as string,
    ),
  );

/** How many objects the bucket holds for academy `t`. */
async function objectsIn(t: Academy): Promise<number> {
  let n = 0;
  for await (const _ of careFiles.list({ prefix: `${fromPublicId("tenant", t.tenantId)}/` })) n++;
  return n;
}

const consents = async (t: Academy, userId: string) =>
  withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
    em.execute<{ consent_text: string; text_version: string }[]>(
      `SELECT consent_text, text_version FROM staff_photo_reuse_consents WHERE user_id = ?::uuid`,
      [fromPublicId("user", userId)],
    ),
  );

let A: Academy;
let B: Academy;
let coachUser: string;
let coachA: AuthData;
let coachB: AuthData;
let adminA: AuthData;
let adminB: AuthData;
let sourceA: { fileId: string; staffId: string };

beforeAll(async () => {
  A = await academy("rua");
  B = await academy("rub");
  coachUser = newPublicId("user");
  coachA = (await member(A, "coach", "Cara Coach", coachUser)).auth;
  coachB = (await member(B, "coach", "Cara Coach", coachUser)).auth;
  adminA = (await member(A, "admin", "Adam A")).auth;
  adminB = (await member(B, "admin", "Bea B")).auth;
  sourceA = await approvedPhoto(coachA, adminA);
});

afterEach(() => {
  _staffPhotoReuseFault.at = undefined;
});

describe("photos elsewhere", () => {
  it("lists the caller's own approved photo in their other academy, by name", async () => {
    const r = await tenancy.photosElsewhere(as(coachB));
    expect(r.consentVersion).toBe(REUSE_CONSENT_VERSION);
    expect(r.academyName).toBe(B.name);
    expect(r.photos.map((p) => [p.academyId, p.academyName])).toEqual([[A.tenantId, A.name]]);
    // No file id or staff id of the other academy is handed out.
    expect(JSON.stringify(r)).not.toContain(sourceA.fileId);
    expect(JSON.stringify(r)).not.toContain(sourceA.staffId);
  });

  it("is empty for an admin who is no member of the other academy", async () => {
    expect((await tenancy.photosElsewhere(as(adminB))).photos).toEqual([]);
  });
});

describe("use this photo", () => {
  it("needs the person's consent", async () => {
    expect(
      await fail(
        tenancy.reuseMyStaffPhoto(
          {
            idempotencyKey: idem(),
            fromAcademyId: A.tenantId,
            consent: false,
            consentVersion: REUSE_CONSENT_VERSION,
          },
          as(coachB),
        ),
      ),
    ).toMatchObject({
      code: "invalid_argument",
      stable: "tenancy_staff_photo_reuse_consent_needed",
    });
  });

  it("refuses a missing or older consent wording, and writes nothing", async () => {
    const filesBefore = await photoFiles(B, coachUser);
    const objectsBefore = await objectsIn(B);
    for (const consentVersion of [undefined, "2026-01-01.v0"])
      expect(
        await fail(
          tenancy.reuseMyStaffPhoto(
            { idempotencyKey: idem(), fromAcademyId: A.tenantId, consent: true, consentVersion },
            as(coachB),
          ),
        ),
      ).toMatchObject({
        code: "failed_precondition",
        stable: "tenancy_staff_photo_reuse_consent_changed",
      });
    // A yes to an older wording is never stored as current: no consent, no copy.
    expect(await consents(B, coachUser)).toEqual([]);
    expect(await photoFiles(B, coachUser)).toEqual(filesBefore);
    expect(await objectsIn(B)).toBe(objectsBefore);
  });

  it("a failed consent write leaves no copy in B", async () => {
    const filesBefore = await photoFiles(B, coachUser);
    const objectsBefore = await objectsIn(B);
    _staffPhotoReuseFault.at = async (point, tenantId) => {
      if (point === "consent" && tenantId === B.tenantId) throw new Error("consent write failed");
    };
    expect(
      (
        await fail(
          tenancy.reuseMyStaffPhoto(
            {
              idempotencyKey: idem(),
              fromAcademyId: A.tenantId,
              consent: true,
              consentVersion: REUSE_CONSENT_VERSION,
            },
            as(coachB),
          ),
        )
      ).code,
    ).not.toBe("ok");
    expect(await consents(B, coachUser)).toEqual([]);
    expect(await photoFiles(B, coachUser)).toEqual(filesBefore);
    expect(await objectsIn(B)).toBe(objectsBefore);
    expect((await tenancy.myStaffPhoto(as(coachB))).status).toBe("missing");
  });

  it("a failed audit removes the copy and the consent again", async () => {
    const filesBefore = await photoFiles(B, coachUser);
    const objectsBefore = await objectsIn(B);
    let copied = false;
    _staffPhotoReuseFault.at = async (point, tenantId) => {
      if (point !== "audit" || tenantId !== B.tenantId) return;
      // The consent row and the copy exist by now (consent first, then the copy).
      expect(await consents(B, coachUser)).toHaveLength(1);
      expect((await photoFiles(B, coachUser)).length).toBe(filesBefore.length + 1);
      copied = true;
      throw new Error("audit failed");
    };
    expect(
      (
        await fail(
          tenancy.reuseMyStaffPhoto(
            {
              idempotencyKey: idem(),
              fromAcademyId: A.tenantId,
              consent: true,
              consentVersion: REUSE_CONSENT_VERSION,
            },
            as(coachB),
          ),
        )
      ).code,
    ).not.toBe("ok");
    expect(copied).toBe(true);
    // Nothing of the attempt stays in B: no consent, no file row, no object.
    expect(await consents(B, coachUser)).toEqual([]);
    expect(await photoFiles(B, coachUser)).toEqual(filesBefore);
    expect(await objectsIn(B)).toBe(objectsBefore);
    expect((await tenancy.myStaffPhoto(as(coachB))).status).toBe("missing");
  });

  it("a copy whose source object is gone is files_file_not_found, and leaves nothing", async () => {
    const other = await academy("rud");
    const user = newPublicId("user");
    const inA = (await member(A, "coach", "Dan", user)).auth;
    const inD = (await member(other, "coach", "Dan", user)).auth;
    const src = await approvedPhoto(inA, adminA);
    const objectsBefore = await objectsIn(other);
    await careFiles.remove(await objectKeyOf(inA, src.fileId));
    expect(
      await fail(
        files.copyStaffPhoto(
          {
            idempotencyKey: idem(),
            sourceTenantId: A.tenantId,
            sourceOwnerId: src.staffId,
            sourceFileId: src.fileId,
          },
          as(inD),
        ),
      ),
    ).toMatchObject({ code: "not_found", stable: "files_file_not_found" });
    // Through the reuse: refused, and no consent or copy stays in the academy.
    expect(
      (
        await fail(
          tenancy.reuseMyStaffPhoto(
            {
              idempotencyKey: idem(),
              fromAcademyId: A.tenantId,
              consent: true,
              consentVersion: REUSE_CONSENT_VERSION,
            },
            as(inD),
          ),
        )
      ).code,
    ).toBe("not_found");
    expect(await consents(other, user)).toEqual([]);
    expect(await photoFiles(other, user)).toEqual([]);
    expect(await objectsIn(other)).toBe(objectsBefore);
  });

  it("a reviewer or admin can't start it: they reach only their own photos", async () => {
    // B's admin is not a member of A: not found, nothing about the coach's photo is touched.
    expect(
      await fail(
        tenancy.reuseMyStaffPhoto(
          {
            idempotencyKey: idem(),
            fromAcademyId: A.tenantId,
            consent: true,
            consentVersion: REUSE_CONSENT_VERSION,
          },
          as(adminB),
        ),
      ),
    ).toMatchObject({ code: "not_found", stable: "tenancy_staff_photo_reuse_not_found" });
    // A's admin signed in to A can't pull the coach's photo either (same academy refused, and the
    // endpoint has no way to name another person).
    expect(
      await fail(
        tenancy.reuseMyStaffPhoto(
          {
            idempotencyKey: idem(),
            fromAcademyId: A.tenantId,
            consent: true,
            consentVersion: REUSE_CONSENT_VERSION,
          },
          as(adminA),
        ),
      ),
    ).toMatchObject({ code: "invalid_argument" });
    expect(await consents(B, adminB.userID!)).toEqual([]);
  });

  it("copies the photo into B as waiting, with a consent record; A is untouched", async () => {
    const before = await rowOf(A, sourceA.staffId);
    const key = idem();
    const mine = await tenancy.reuseMyStaffPhoto(
      {
        idempotencyKey: key,
        fromAcademyId: A.tenantId,
        consent: true,
        consentVersion: REUSE_CONSENT_VERSION,
      },
      as(coachB),
    );
    expect(mine.status).toBe("pending");
    expect(mine.approved).toBeNull();
    // A retry is the same reuse: one copy, one consent.
    await tenancy.reuseMyStaffPhoto(
      {
        idempotencyKey: key,
        fromAcademyId: A.tenantId,
        consent: true,
        consentVersion: REUSE_CONSENT_VERSION,
      },
      as(coachB),
    );
    const rows = await consents(B, coachUser);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.text_version).toBe(REUSE_CONSENT_VERSION);
    expect(await photoFiles(B, coachUser)).toHaveLength(1);
    expect(rows[0]!.consent_text).toContain(A.name);
    expect(rows[0]!.consent_text).toContain(B.name);
    // A's row is exactly as it was (no write, no version bump).
    expect(await rowOf(A, sourceA.staffId)).toEqual(before);
    // B's waiting file is a new file, not A's.
    const rowB = await rowOf(B, mine.staffId!);
    expect(rowB?.pending_file_id).toBeTruthy();
    expect(rowB?.pending_file_id).not.toBe(fromPublicId("file", sourceA.fileId));
    // It waits for B's review: B's admin sees it in the queue.
    const q = await tenancy.staffPhotoQueue({ status: "pending" }, as(adminB));
    expect(q.rows.map((r) => r.staffId)).toContain(mine.staffId);
  });

  it("erasing either copy leaves the other intact", async () => {
    const mineB = await tenancy.myStaffPhoto(as(coachB));
    const pendingB = (await rowOf(B, mineB.staffId!))!.pending_file_id!;
    const pendingId = (await tenancy.staffPhotoQueue({ status: "pending" }, as(adminB))).rows.find(
      (r) => r.staffId === mineB.staffId,
    )!.pendingFileId!;
    await markClean(coachB, pendingId);
    await tenancy.reviewStaffPhoto(
      {
        idempotencyKey: idem(),
        staffId: mineB.staffId!,
        pendingFileId: pendingId,
        decision: "approve",
      },
      as(adminB),
    );
    expect(fromPublicId("file", pendingId)).toBe(pendingB);
    // Remove B's copy: A's approved photo stays.
    await tenancy.removeMyStaffPhoto({ idempotencyKey: idem() }, as(coachB));
    expect((await rowOf(B, mineB.staffId!))?.approved_file_id).toBeNull();
    expect((await rowOf(A, sourceA.staffId))?.approved_file_id).toBe(
      fromPublicId("file", sourceA.fileId),
    );
    expect((await files.fileInfo({ fileIds: [sourceA.fileId] }, as(coachA))).files).toHaveLength(1);
    // The real objects: B's copy is gone from the bucket, A's stays.
    expect(await careFiles.exists(await objectKeyOf(coachA, sourceA.fileId))).toBe(true);
    expect(await objectsIn(B)).toBe(0);
  });

  it("account erasure deletes the consent records", async () => {
    const other = await academy("ruc");
    const user = newPublicId("user");
    const inA = (await member(A, "coach", "Eve", user)).auth;
    const inC = (await member(other, "coach", "Eve", user)).auth;
    await approvedPhoto(inA, adminA);
    await tenancy.reuseMyStaffPhoto(
      {
        idempotencyKey: idem(),
        fromAcademyId: A.tenantId,
        consent: true,
        consentVersion: REUSE_CONSENT_VERSION,
      },
      as(inC),
    );
    expect(await consents(other, user)).toHaveLength(1);
    await onStaffPhotoAccountErased({
      version: 1,
      dedupeKey: `test:${newPublicId("event")}`,
      userId: user,
      occurredAt: new Date().toISOString(),
    } as never);
    expect(await consents(other, user)).toEqual([]);
  });
});
