import { STAFF_PHOTO_NOTICE_VERSION } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, iam, identity, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { FileRow } from "../../../../../files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../files/src/database/orm";

/*
 * The website's staff photo reads (sites revamp, content contract §4): the same clause as
 * `GET /tenancy/staff/photos/links`. Only an approved photo of an active staff record whose person
 * still holds a staff role appears; a waiting photo, a leaver, another academy's record or a junk
 * id never does, and the link is the derived copy's, signed now. The staff photo notice line
 * (ACA-683): a coach who has not acknowledged it is not shown on the website (initials), unless the
 * academy turned the notice off; the coach's own website profile still counts their photo.
 */

const as = (a: AuthData) => ({ authData: a });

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
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}
type Academy = Awaited<ReturnType<typeof academy>>;

async function coach(t: Academy, name: string) {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role: "coach", scopeId: t.rootScopeId },
    as(t.owner),
  );
  const { staffId } = await tenancy.saveStaff(
    { userId, name, title: "coach", email: null },
    as(t.owner),
  );
  const auth = authAs({
    tenantID: t.tenantId,
    userID: userId,
    grants: [grant("coach", t.rootPath)],
    name,
  });
  return { userId, staffId, auth, name };
}

/** The coach acknowledges the staff photo notice line (ACA-683) in their academy. */
const acknowledge = (who: AuthData) =>
  settings.putValue(
    {
      idempotencyKey: idem(),
      scope: "user",
      key: "staff.photo.noticeAcknowledged",
      value: STAFF_PHOTO_NOTICE_VERSION,
    },
    as(who),
  );

/** An image uploaded by `who`, left as the scanner and the deriver would leave it. */
async function upload(who: AuthData): Promise<string> {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "staff_official_photo",
      name: "photo.png",
      mime: "image/png",
      sizeBytes: 4,
    },
    as(who),
  );
  await withTenant(await filesOrm(), who, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = "clean";
    row.variants = ["256", "1024"];
  });
  return r.file.id;
}

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("ssp");
  B = await academy("ssq");
});

describe("siteStaffPhotos / siteStaffPhotoUrl", () => {
  it("approved only, in the caller's order; never waiting, a leaver, another academy or junk", async () => {
    const approved = await coach(A, "Amal Approved");
    const waiting = await coach(A, "Wael Waiting");
    const leaver = await coach(A, "Lina Leaver");
    const elsewhere = await coach(B, "Dina Elsewhere");
    for (const c of [approved, waiting, leaver, elsewhere]) await acknowledge(c.auth);
    for (const c of [approved, leaver])
      await tenancy.setStaffPhoto(
        { idempotencyKey: idem(), staffId: c.staffId, fileId: await upload(A.owner) },
        as(A.owner),
      );
    await tenancy.setStaffPhoto(
      { idempotencyKey: idem(), staffId: elsewhere.staffId, fileId: await upload(B.owner) },
      as(B.owner),
    );
    await tenancy.submitMyStaffPhoto(
      { idempotencyKey: idem(), fileId: await upload(waiting.auth) },
      as(waiting.auth),
    );
    await tenancy.saveStaff(
      {
        staffId: leaver.staffId,
        userId: leaver.userId,
        name: leaver.name,
        title: "coach",
        status: "left",
      },
      as(A.owner),
    );
    const ids = [waiting, elsewhere, leaver, approved].map((c) => c.staffId);
    const r = await tenancy.siteStaffPhotos({
      tenantId: A.tenantId,
      staffIds: [...ids, "stf_junk", approved.staffId],
    });
    expect(r.staffIds).toEqual([approved.staffId]);
    expect(
      (await tenancy.siteStaffPhotos({ tenantId: A.tenantId, staffIds: [] })).staffIds,
    ).toEqual([]);

    const url = (staffId: string, size: "256" | "1024" = "256", tenantId = A.tenantId) =>
      tenancy.siteStaffPhotoUrl({ tenantId, staffId, size });
    expect((await url(approved.staffId)).url).toMatch(/^https?:\/\//);
    expect((await url(approved.staffId, "1024")).url).toMatch(/^https?:\/\//);
    for (const id of [waiting.staffId, leaver.staffId, elsewhere.staffId, "stf_junk"])
      expect((await url(id)).url, id).toBeNull();
    // Another academy's tenant never signs this academy's photo.
    expect((await url(approved.staffId, "256", B.tenantId)).url).toBeNull();
    // Removed: gone at once.
    await tenancy.setStaffPhoto(
      { idempotencyKey: idem(), staffId: approved.staffId, fileId: null },
      as(A.owner),
    );
    expect((await url(approved.staffId)).url).toBeNull();
  });
});

describe("the staff photo notice line on the website (ACA-683)", () => {
  async function photographed(t: Academy, name: string) {
    const c = await coach(t, name);
    await tenancy.setStaffPhoto(
      { idempotencyKey: idem(), staffId: c.staffId, fileId: await upload(t.owner) },
      as(t.owner),
    );
    return c;
  }

  it("before the acknowledgement the website shows initials; after it, the photo", async () => {
    const c = await photographed(A, "Nadia Notyet");
    const shown = () => tenancy.siteStaffPhotos({ tenantId: A.tenantId, staffIds: [c.staffId] });
    const url = () =>
      tenancy.siteStaffPhotoUrl({ tenantId: A.tenantId, staffId: c.staffId, size: "256" });
    expect((await shown()).staffIds).toEqual([]);
    expect((await url()).url).toBeNull();
    // The coach's own website profile still counts their own photo; nobody else's view does.
    expect(
      (
        await tenancy.siteStaffPhotos({
          tenantId: A.tenantId,
          staffIds: [c.staffId],
          viewerUserId: c.userId,
        })
      ).staffIds,
    ).toEqual([c.staffId]);
    expect(
      (
        await tenancy.siteStaffPhotos({
          tenantId: A.tenantId,
          staffIds: [c.staffId],
          viewerUserId: newPublicId("user"),
        })
      ).staffIds,
    ).toEqual([]);

    await acknowledge(c.auth);
    expect((await shown()).staffIds).toEqual([c.staffId]);
    expect((await url()).url).toMatch(/^https?:\/\//);
  });

  it("with the academy setting off, the website shows the photo without the acknowledgement", async () => {
    const C = await academy("ssr");
    const c = await photographed(C, "Omar Off");
    expect(
      (await tenancy.siteStaffPhotos({ tenantId: C.tenantId, staffIds: [c.staffId] })).staffIds,
    ).toEqual([]);
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "staff.photo.requireAcknowledgement",
        value: false,
      },
      as(C.owner),
    );
    expect(
      (await tenancy.siteStaffPhotos({ tenantId: C.tenantId, staffIds: [c.staffId] })).staffIds,
    ).toEqual([c.staffId]);
  });
});
