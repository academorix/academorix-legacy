import { STAFF_PUSH_COPY } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, iam, identity, notifications, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { FileRow } from "../../../../../files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../files/src/database/orm";
import { photoNoticeId } from "../services/staff-photo-notices";

/*
 * ACA-1470: staff official photo notices through notifications.emitIntents. A submit tells every
 * `staff.photos.review` holder except the person who added it ("waiting"); a review tells the
 * staff member "approved" or "not approved"; a photo a reviewer adds for someone tells them it was
 * approved. Kind only: no image, file id, link or name in any notice. Each is sent once. Another
 * academy's reviewers hear nothing.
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
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia",
  });
  return { ...t, owner };
}
type Academy = Awaited<ReturnType<typeof academy>>;

async function member(t: Academy, role: string, name: string) {
  const userId = newPublicId("user");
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

async function upload(who: AuthData): Promise<string> {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "staff_official_photo",
      name: "me.png",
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

const submit = (who: AuthData, fileId: string) =>
  tenancy.submitMyStaffPhoto({ idempotencyKey: idem(), fileId }, as(who));

const review = (
  who: AuthData,
  staffId: string,
  pendingFileId: string,
  decision: "approve" | "reject",
) =>
  tenancy.reviewStaffPhoto(
    {
      idempotencyKey: idem(),
      staffId,
      pendingFileId,
      decision,
      ...(decision === "reject" ? { reason: "Please use a photo with a plain background" } : {}),
    },
    as(who),
  );

/** The person's staff inbox rows of one photo kind. */
const inbox = async (t: Academy, userId: string, kind: string) =>
  (
    await notifications.notifications(
      { category: "staff" },
      { authData: authAs({ tenantID: t.tenantId, userID: userId, name: "Staff" }) },
    )
  ).items.filter((n) => n.kind === kind);

let A: Academy;
let B: Academy;
let admin1: Awaited<ReturnType<typeof member>>;
let admin2: Awaited<ReturnType<typeof member>>;
let desk: Awaited<ReturnType<typeof member>>;
let coach: Awaited<ReturnType<typeof member>>;
let adminB: Awaited<ReturnType<typeof member>>;

beforeAll(async () => {
  A = await academy("sphn");
  B = await academy("sphnb");
  admin1 = await member(A, "admin", "Adam Admin");
  admin2 = await member(A, "admin", "Amal Admin");
  desk = await member(A, "front_desk", "Dina Desk");
  coach = await member(A, "coach", "Cyrus Coach");
  adminB = await member(B, "admin", "Bilal Admin");
});

/** Nothing in a notice names a file, a link or a person. */
function expectKindOnly(row: unknown, fileId: string) {
  const text = JSON.stringify(row);
  expect(text).not.toContain(fileId);
  expect(text).not.toMatch(/fil_|https?:\/\/|Dina|Adam|Amal|plain background/);
}

describe("a photo waits", () => {
  it("tells every reviewer once, kind only; not a non-reviewer, not another academy", async () => {
    const f = await upload(desk.auth);
    const { staffId } = await submit(desk.auth, f);
    for (const r of [admin1, admin2]) {
      const rows = await inbox(A, r.userId, "staff_photo_waiting");
      const mine = rows.filter((n) => n.data.staffId === staffId);
      expect(mine, r.userId).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        title: STAFF_PUSH_COPY.staff_photo_waiting.title,
        body: STAFF_PUSH_COPY.staff_photo_waiting.body,
      });
      expectKindOnly(mine[0], f);
    }
    expect(await inbox(A, coach.userId, "staff_photo_waiting")).toHaveLength(0);
    expect(await inbox(A, desk.userId, "staff_photo_waiting")).toHaveLength(0);
    expect(await inbox(B, adminB.userId, "staff_photo_waiting")).toHaveLength(0);

    // The same photo submitted again: no second notice (photo + event is the key).
    await submit(desk.auth, f);
    expect(
      (await inbox(A, admin1.userId, "staff_photo_waiting")).filter(
        (n) => n.data.staffId === staffId,
      ),
    ).toHaveLength(1);
  });

  it("a reviewer who adds their own photo is not told about it; the other reviewer is", async () => {
    const f = await upload(admin1.auth);
    const { staffId } = await submit(admin1.auth, f);
    const own = (await inbox(A, admin1.userId, "staff_photo_waiting")).filter(
      (n) => n.data.staffId === staffId,
    );
    expect(own).toHaveLength(0);
    const other = (await inbox(A, admin2.userId, "staff_photo_waiting")).filter(
      (n) => n.data.staffId === staffId,
    );
    expect(other).toHaveLength(1);
  });

  it("the notice id is a one-way hash of the photo: never the file id", () => {
    const id = photoNoticeId("fil_0123456789abcdef");
    expect(id).toMatch(/^sph_[0-9a-f]{32}$/);
    expect(id).not.toContain("0123456789abcdef");
    expect(photoNoticeId("fil_0123456789abcdef")).toBe(id);
  });
});

describe("a photo is decided", () => {
  it("approved: the staff member is told once, kind only", async () => {
    const f = await upload(desk.auth);
    const { staffId } = await submit(desk.auth, f);
    await review(admin1.auth, staffId!, f, "approve");
    const rows = await inbox(A, desk.userId, "staff_photo_approved");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: STAFF_PUSH_COPY.staff_photo_approved.title });
    expectKindOnly(rows[0], f);
    // The reviewer hears nothing about their own decision.
    expect(await inbox(A, admin1.userId, "staff_photo_approved")).toHaveLength(0);
  });

  it("rejected: the staff member is told; the reason stays off the notice", async () => {
    const f = await upload(coach.auth);
    const { staffId } = await submit(coach.auth, f);
    await review(admin2.auth, staffId!, f, "reject");
    const rows = await inbox(A, coach.userId, "staff_photo_rejected");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ body: STAFF_PUSH_COPY.staff_photo_rejected.body });
    expectKindOnly(rows[0], f);
    // Their own profile carries the reason.
    expect((await tenancy.myStaffPhoto(as(coach.auth))).rejection?.reason).toContain(
      "plain background",
    );
  });

  it("a photo a reviewer adds for someone: they hear it was approved", async () => {
    const other = await member(A, "coach", "Hana Coach");
    // The staff record exists once they have submitted (or joined); submit then let a reviewer
    // replace it with a photo of their own upload.
    const first = await upload(other.auth);
    const { staffId } = await submit(other.auth, first);
    const f = await upload(admin1.auth);
    await tenancy.setStaffPhoto(
      { idempotencyKey: idem(), staffId: staffId!, fileId: f },
      as(admin1.auth),
    );
    const rows = await inbox(A, other.userId, "staff_photo_approved");
    expect(rows).toHaveLength(1);
    expectKindOnly(rows[0], f);
  });
});
