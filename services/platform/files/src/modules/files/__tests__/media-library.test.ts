import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, files, tenancy } from "~encore/clients";

import { idem } from "#lib/testing";
import { authAs } from "#lib/synthetic-auth";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { variantKey } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { _mediaOwners, MEDIA_LIBRARY_PURPOSES } from "../actions/media-library.action";
import { noticeHoldTenant } from "../actions/notice-holds";
import { getOrm } from "../../../database/orm";

/*
 * The media library (ACA-893): only the three consented purposes, each read through its owner
 * service's consent check (stubbed here through `_mediaOwners`), only for `media.manage`; a
 * take-down hides the item at once on every surface, is audited without a file name and schedules
 * the object deletion; a consent withdrawal takes the same path; tenants never see each other.
 */

const FILE_NAME = "Layla Hassan under-10 trophy.png";

let A: OpsWorld;
let B: OpsWorld;
/** File ids the stubbed owner check refuses (consent gone, post held, photo not approved). */
const refused = new Set<string>();

beforeAll(async () => {
  A = await opsWorld("mla");
  B = await opsWorld("mlb");
});

beforeEach(() => {
  refused.clear();
  _mediaOwners.check = async (_tenant, _purpose, items) =>
    items.filter((i) => !refused.has(i.fileId)).map((i) => i.fileId);
});

afterEach(() => {
  _mediaOwners.check = undefined;
  _mediaOwners.noticePending = undefined;
  vi.restoreAllMocks();
});

/** A clean, attached file of `purpose` with its derived copies in the bucket. */
async function seed(
  w: OpsWorld,
  purpose: string,
  opts: { ownerId?: string; variants?: string[] } = {},
) {
  const ownerId = opts.ownerId ?? newPublicId("communityPost");
  const variants = opts.variants ?? ["256", "1024"];
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: FILE_NAME, mime: "image/png", sizeBytes: 4 },
    { authData: w.owner },
  );
  const row = await withTenant(await getOrm(), w.owner, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    f.status = "clean";
    f.variants = variants;
    f.scannedAt = new Date();
    return f;
  });
  await careFiles.upload(row.objectKey, Buffer.from("orig"));
  // Each file's widths carry their own bytes: a library copy is compared with the staff photos'
  // content hashes (ACA-683 #8d d3), so two seeded files must never look like the same picture.
  for (const v of variants)
    await careFiles.upload(variantKey(row.objectKey, v), Buffer.from(`v:${r.file.id}:${v}`));
  await files.attachFiles({ fileIds: [r.file.id], ownerId, readers: [] }, { authData: w.owner });
  return { id: r.file.id, ownerId, key: row.objectKey };
}

const listIds = async (w: OpsWorld, purpose?: string) =>
  (await files.mediaLibrary({ purpose, limit: 60 }, { authData: w.owner })).items.map((i) => i.id);

const hiddenAt = async (w: OpsWorld, id: string) =>
  withTenant(
    await getOrm(),
    w.owner,
    async (em) => (await em.findOneOrFail(FileRow, { id: id as never })).hiddenAt ?? null,
  );

const cleanupReasons = async (key: string) =>
  withGlobal(await getOrm(), (em) =>
    em.execute<{ reason: string; next_attempt_at: Date }[]>(
      `SELECT reason, next_attempt_at FROM object_cleanup WHERE object_key LIKE ?`,
      [`${key}%`],
    ),
  );

describe("the media library", () => {
  it("lists the three consented purposes only, as signed derived copies", async () => {
    const community = await seed(A, "community_media");
    const goal = await seed(A, "goal_photo", { ownerId: newPublicId("goalCheckIn") });
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const document = await seed(A, "document", { ownerId: newPublicId("document") });
    const page = await files.mediaLibrary({ limit: 60 }, { authData: A.owner });
    const ids = page.items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining([community.id, goal.id, staff.id]));
    expect(ids).not.toContain(document.id);
    for (const i of page.items) {
      expect(MEDIA_LIBRARY_PURPOSES).toContain(i.purpose);
      expect(i.thumbnailUrl).toBeTruthy();
      // No file name, uploader or owner record in what staff are handed.
      expect(JSON.stringify(i)).not.toContain(FILE_NAME);
    }
    expect(await listIds(A, "goal_photo")).toEqual([goal.id]);
  });

  it("refuses a purpose outside the three, everywhere", async () => {
    await expect(
      files.mediaLibrary({ purpose: "document" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      files.takeDownOwnedMedia(
        { ownerIds: [newPublicId("document")], purpose: "document", reason: "consent_withdrawn" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const doc = await seed(A, "document", { ownerId: newPublicId("document") });
    await expect(
      files.takeDownMedia(
        { idempotencyKey: idem(), fileId: doc.id, reason: "not media" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const photo = await seed(A, "community_media");
    for (const purpose of ["brand_logo", "document", "pickup_photo", "staff_official_photo"])
      await expect(
        files.copyLibraryMedia(
          { idempotencyKey: idem(), fileId: photo.id, purpose },
          { authData: A.owner },
        ),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("answers only staff with media.manage", async () => {
    const photo = await seed(A, "community_media");
    for (const who of [A.coach, A.headCoach, A.frontDesk, A.guardian]) {
      await expect(files.mediaLibrary({}, { authData: who })).rejects.toMatchObject({
        code: "permission_denied",
      });
      await expect(
        files.takeDownMedia(
          { idempotencyKey: idem(), fileId: photo.id, reason: "no" },
          { authData: who },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
    }
  });

  it("leaves out an item its owner service's consent check refuses", async () => {
    const shown = await seed(A, "community_media");
    const withdrawn = await seed(A, "community_media");
    refused.add(withdrawn.id);
    const ids = await listIds(A, "community_media");
    expect(ids).toContain(shown.id);
    expect(ids).not.toContain(withdrawn.id);
    await expect(
      files.copyLibraryMedia(
        { idempotencyKey: idem(), fileId: withdrawn.id, purpose: "community_media" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("keeps tenants apart", async () => {
    const a = await seed(A, "community_media");
    const b = await seed(B, "community_media");
    expect(await listIds(B)).toContain(b.id);
    expect(await listIds(B)).not.toContain(a.id);
    await expect(
      files.takeDownMedia(
        { idempotencyKey: idem(), fileId: a.id, reason: "not yours" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      files.copyLibraryMedia(
        { idempotencyKey: idem(), fileId: a.id, purpose: "community_media" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // A consent take-down named by B's owner never reaches A's file.
    await files.takeDownOwnedMedia(
      { ownerIds: [a.ownerId], purpose: "community_media", reason: "consent_withdrawn" },
      { authData: authAs({ tenantID: B.tenantId, name: "Consent withdrawal" }) },
    );
    expect(await hiddenAt(A, a.id)).toBeNull();
    expect(await listIds(A)).toContain(a.id);
  });
});

describe("taking an item down", () => {
  it("hides it from every list and route at once and schedules the deletion", async () => {
    const photo = await seed(A, "community_media");
    const kept = await seed(A, "community_media", { ownerId: photo.ownerId });
    const before = Date.now();
    const out = await files.takeDownMedia(
      { idempotencyKey: idem(), fileId: photo.id, reason: "A parent asked us to remove it" },
      { authData: A.owner },
    );
    expect(out.id).toBe(photo.id);
    expect(new Date(out.deleteAfter).getTime()).toBeGreaterThanOrEqual(before + 29 * 86_400_000);
    // The library, the owner routes and the generic routes, the uploader included.
    expect(await listIds(A)).not.toContain(photo.id);
    expect(await listIds(A)).toContain(kept.id);
    const batch = await files.ownedFileUrls(
      {
        items: [
          { fileId: photo.id, ownerId: photo.ownerId },
          { fileId: kept.id, ownerId: kept.ownerId },
        ],
        purpose: "community_media",
        variant: "1024",
      },
      { authData: A.owner },
    );
    expect(batch.urls.map((u) => u.fileId)).toEqual([kept.id]);
    await expect(
      files.ownedFileUrl(
        { fileId: photo.id, ownerId: photo.ownerId, purpose: "community_media", variant: "256" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      files.downloadUrl({ fileId: photo.id, variant: "256" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      files.fileStatus({ fileId: photo.id }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      files.attachFiles(
        { fileIds: [photo.id], ownerId: photo.ownerId, readers: [] },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // Its objects wait in the outbox until the retention window ends.
    const entries = await cleanupReasons(photo.key);
    expect(entries.length).toBeGreaterThanOrEqual(3);
    for (const e of entries) {
      expect(e.reason).toBe("media_takedown");
      expect(new Date(e.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    }
    // Still in the bucket until then.
    expect(await careFiles.exists(photo.key)).toBe(true);
  });

  it("asks for a reason, and a second take-down answers like the first", async () => {
    const photo = await seed(A, "goal_photo", { ownerId: newPublicId("goalCheckIn") });
    await expect(
      files.takeDownMedia(
        { idempotencyKey: idem(), fileId: photo.id, reason: "  " },
        {
          authData: A.owner,
        },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const first = await files.takeDownMedia(
      { idempotencyKey: idem(), fileId: photo.id, reason: "Wrong child" },
      { authData: A.owner },
    );
    const again = await files.takeDownMedia(
      { idempotencyKey: idem(), fileId: photo.id, reason: "Wrong child" },
      { authData: A.owner },
    );
    expect(again.hiddenAt).toBe(first.hiddenAt);
  });

  it("writes an audit entry with the actor, the reason and the item id, never the file name", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const photo = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    await files.takeDownMedia(
      { idempotencyKey: idem(), fileId: photo.id, reason: "Out of date" },
      { authData: A.owner },
    );
    const rows = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "file.taken_down" && m.target.id === photo.id);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.actor.userId).toBe(A.owner.userID);
    expect(row.reason).toBe("Out of date");
    expect(row.target.label).toBe("staff_official_photo");
    expect(JSON.stringify(row)).not.toContain(FILE_NAME);
  });

  it("takes a copy made from the item down with it", async () => {
    const photo = await seed(A, "community_media");
    const { file: copy } = await files.copyLibraryMedia(
      { idempotencyKey: idem(), fileId: photo.id, purpose: "community_media" },
      { authData: A.owner },
    );
    expect(copy.status).toBe("clean");
    expect(copy.mime).toBe("image/webp");
    expect(copy.name).not.toContain("Layla");
    const out = await files.takeDownMedia(
      { idempotencyKey: idem(), fileId: photo.id, reason: "Consent question" },
      { authData: A.owner },
    );
    expect(out.copies).toBe(1);
    expect(await hiddenAt(A, copy.id)).not.toBeNull();
    await expect(
      files.fileStatus({ fileId: copy.id }, { authData: A.owner }),
    ).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("a family's consent withdrawal", () => {
  it("takes the owner's items down through the same path, as the system", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const post = newPublicId("communityPost");
    const one = await seed(A, "community_media", { ownerId: post });
    const two = await seed(A, "community_media", { ownerId: post });
    const other = await seed(A, "community_media");
    const r = await files.takeDownOwnedMedia(
      { ownerIds: [post], purpose: "community_media", reason: "consent_withdrawn" },
      { authData: authAs({ tenantID: A.tenantId, name: "Community" }) },
    );
    expect(r.hidden).toBe(2);
    const ids = await listIds(A);
    expect(ids).not.toContain(one.id);
    expect(ids).not.toContain(two.id);
    expect(ids).toContain(other.id);
    const rows = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "file.taken_down" && [one.id, two.id].includes(m.target.id));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.reason).toBe("consent_withdrawn");
      expect(row.actor.role).toBe("system");
      expect(JSON.stringify(row)).not.toContain(FILE_NAME);
    }
    // Idempotent: a redelivery hides nothing more.
    expect(
      (
        await files.takeDownOwnedMedia(
          { ownerIds: [post], purpose: "community_media", reason: "consent_withdrawn" },
          { authData: authAs({ tenantID: A.tenantId, name: "Community" }) },
        )
      ).hidden,
    ).toBe(0);
  });

  it("refuses any other reason", async () => {
    await expect(
      files.takeDownOwnedMedia(
        { ownerIds: [newPublicId("communityPost")], purpose: "community_media", reason: "tidy" },
        { authData: authAs({ tenantID: A.tenantId, name: "Community" }) },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("RLS", () => {
  it("a hidden row stays in its tenant", async () => {
    const photo = await seed(A, "community_media");
    await files.takeDownMedia(
      { idempotencyKey: idem(), fileId: photo.id, reason: "x" },
      { authData: A.owner },
    );
    const inB = await withTenant(await getOrm(), B.owner, (em) =>
      em.find(FileRow, { id: photo.id as never }),
    );
    expect(inB).toHaveLength(0);
    expect(fromPublicId("file", photo.id)).toBeTruthy();
  });
});

describe("a Showcase review hold (spec 059 requirement 6.6, spec 055 CD-19)", () => {
  const showcase = () => ({ authData: authAs({ tenantID: A.tenantId, name: "Showcase" }) });

  /** A clean `showcase_output` file owned by a new output id, with its objects in the bucket. */
  async function output(w: OpsWorld) {
    const outputId = newPublicId("showcaseOutput");
    const s = await seed(w, "community_media");
    await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, {
        id: toPublicId("file", fromPublicId("file", s.id)),
      });
      f.purpose = "showcase_output";
      f.ownerId = outputId;
    });
    return { ...s, outputId };
  }

  const entries = async (key: string) =>
    withGlobal(await getOrm(), (em) =>
      em.execute<{ reason: string; held: boolean; due: boolean }[]>(
        `SELECT reason, next_attempt_at = 'infinity'::timestamptz AS held,
                next_attempt_at > now() + interval '29 days' AS due
           FROM object_cleanup WHERE object_key LIKE ?`,
        [`${key}%`],
      ),
    );

  it("keeps a taken-down output's objects while held, and lets them go a window after release", async () => {
    const o = await output(A);
    await files.takeDownShowcaseOutputs(
      { outputIds: [o.outputId], reason: "post_removed" },
      showcase(),
    );
    expect((await entries(o.key)).length).toBeGreaterThan(0);
    const held = await files.holdShowcaseOutputs(
      { outputIds: [o.outputId], held: true },
      showcase(),
    );
    expect(held.objects).toBeGreaterThan(0);
    for (const e of await entries(o.key))
      expect(e).toMatchObject({ reason: "media_takedown", held: true });
    expect(await hiddenAt(A, o.id)).not.toBeNull();
    await files.holdShowcaseOutputs({ outputIds: [o.outputId], held: false }, showcase());
    const after = await entries(o.key);
    expect(after.length).toBeGreaterThan(0);
    // Closing starts the window again: due files.media.takedownDays (30) from the release.
    for (const e of after) expect(e).toMatchObject({ held: false, due: true });
    expect(await hiddenAt(A, o.id)).not.toBeNull();
  });

  it("holds even when the hold lands before the hide", async () => {
    const o = await output(A);
    await files.holdShowcaseOutputs({ outputIds: [o.outputId], held: true }, showcase());
    await files.takeDownShowcaseOutputs(
      { outputIds: [o.outputId], reason: "post_removed" },
      showcase(),
    );
    const e = await entries(o.key);
    expect(e.length).toBeGreaterThan(0);
    for (const x of e) expect(x.held).toBe(true);
  });

  it("a release before the hide leaves the hide to record its own window", async () => {
    const o = await output(A);
    await files.holdShowcaseOutputs({ outputIds: [o.outputId], held: true }, showcase());
    await files.holdShowcaseOutputs({ outputIds: [o.outputId], held: false }, showcase());
    expect(await entries(o.key)).toHaveLength(0);
  });

  it("reaches no other academy's output", async () => {
    const o = await output(A);
    await files.takeDownShowcaseOutputs(
      { outputIds: [o.outputId], reason: "post_removed" },
      showcase(),
    );
    const r = await files.holdShowcaseOutputs(
      { outputIds: [o.outputId], held: true },
      { authData: authAs({ tenantID: B.tenantId, name: "Showcase" }) },
    );
    expect(r.objects).toBe(0);
    for (const e of await entries(o.key)) expect(e.held).toBe(false);
  });
});

/*
 * ACA-683 promotion #8b: a staff photo whose staff member has not acknowledged the photo notice is
 * not offered by Showcase's picker, is named as waiting to Showcase's checks (which refuse it) and
 * its bytes are refused to the renderer; the staff media library is unchanged. Tenancy's own
 * answer (setting, acknowledgement, fail safe) is covered in tenancy/staff-photos.test.ts.
 */
describe("the staff photo notice line in Showcase's library", () => {
  const waiting = new Set<string>();
  beforeEach(() => {
    waiting.clear();
    _mediaOwners.noticePending = async (_tenant, items) =>
      items.filter((i) => waiting.has(i.fileId)).map((i) => i.fileId);
  });
  const showcaseIds = async (w: OpsWorld) =>
    (
      await files.showcaseLibrary(
        { purpose: "staff_official_photo", limit: 60 },
        { authData: w.owner },
      )
    ).items.map((i) => i.id);

  it("the picker hides it until the acknowledgement, then shows it", async () => {
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    waiting.add(staff.id);
    expect(await showcaseIds(A)).not.toContain(staff.id);
    // The staff media library is a staff view: unchanged.
    expect(await listIds(A, "staff_official_photo")).toContain(staff.id);
    waiting.delete(staff.id);
    expect(await showcaseIds(A)).toContain(staff.id);
  });

  it("Showcase's check names it as waiting, still listed for the take-down sweep", async () => {
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const community = await seed(A, "community_media");
    waiting.add(staff.id);
    waiting.add(community.id); // only staff photos are asked about the notice
    const r = await files.libraryMediaShown(
      { fileIds: [staff.id, community.id] },
      { authData: A.owner },
    );
    expect(r.items.map((i) => i.fileId)).toEqual(expect.arrayContaining([staff.id, community.id]));
    expect(r.noticePending).toEqual([staff.id]);
    waiting.delete(staff.id);
    const after = await files.libraryMediaShown({ fileIds: [staff.id] }, { authData: A.owner });
    expect(after.noticePending).toEqual([]);
  });

  it("refuses its bytes to the renderer while it waits", async () => {
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    waiting.add(staff.id);
    await expect(
      files.libraryMediaContent({ fileId: staff.id }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    waiting.delete(staff.id);
    const ok = await files.libraryMediaContent({ fileId: staff.id }, { authData: A.owner });
    expect(ok.base64.length).toBeGreaterThan(0);
  });
});

describe("staff photo notice holds (ACA-683 #8c, flag staffPhoto.hideUnacknowledgedPublished)", () => {
  /** Staff photos whose staff member has not acknowledged the notice (tenancy stubbed). */
  const waiting = new Set<string>();
  const flag = (on: boolean) =>
    vi.spyOn(config, "academyCapabilityFlag").mockResolvedValue({ on, source: "store" });

  beforeEach(() => {
    waiting.clear();
    _mediaOwners.noticePending = async (_tenant, items) =>
      items.filter((i) => waiting.has(i.fileId)).map((i) => i.fileId);
    vi.spyOn(tenancy, "staffPhotosShown").mockImplementation(async (req) => ({
      fileIds: req.items.map((i) => i.fileId),
      noticePending: req.items.filter((i) => waiting.has(i.fileId)).map((i) => i.fileId),
    }));
  });

  const copyInto = (w: OpsWorld, fileId: string, purpose: string) =>
    files.copyLibraryMedia({ idempotencyKey: idem(), fileId, purpose }, { authData: w.owner });

  /** A copy attached to a community post, its 1024 px copy made, as the feed signs it. */
  async function postedCopy(w: OpsWorld, staffId: string) {
    const { file } = await copyInto(w, staffId, "community_media");
    const postId = newPublicId("communityPost");
    const key = await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, {
        id: toPublicId("file", fromPublicId("file", file.id)),
      });
      f.variants = ["1024"];
      return f.objectKey;
    });
    await careFiles.upload(variantKey(key, "1024"), Buffer.from("v"));
    await files.attachFiles(
      { fileIds: [file.id], ownerId: postId, readers: [] },
      { authData: w.owner },
    );
    return { id: file.id, postId };
  }

  const feedSigns = async (w: OpsWorld, c: { id: string; postId: string }) =>
    (
      await files.ownedFileUrls(
        {
          items: [{ fileId: c.id, ownerId: c.postId }],
          purpose: "community_media",
          variant: "1024",
        },
        { authData: w.guardian },
      )
    ).urls.length > 0;

  const heldAt = async (w: OpsWorld, id: string) =>
    withTenant(
      await getOrm(),
      w.owner,
      async (em) =>
        (await em.findOneOrFail(FileRow, { id: toPublicId("file", fromPublicId("file", id)) }))
          .noticeHeldAt ?? null,
    );

  it("copyLibraryMedia refuses a waiting staff photo for a community post, not for staff", async () => {
    flag(true);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    waiting.add(staff.id);
    await expect(copyInto(A, staff.id, "community_media")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    // An Activity comment is staff only: allowed.
    await expect(copyInto(A, staff.id, "activity_attachment")).resolves.toBeTruthy();
    waiting.delete(staff.id);
    await expect(copyInto(A, staff.id, "community_media")).resolves.toBeTruthy();
  });

  it("with the flag off the copy is allowed and nothing is held", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    waiting.add(staff.id);
    const c = await postedCopy(A, staff.id);
    await noticeHoldTenant(A.tenantId, false);
    expect(await heldAt(A, c.id)).toBeNull();
    expect(await feedSigns(A, c)).toBe(true);
  });

  it("a copy already posted is held until the acknowledgement, then restored by itself", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    waiting.add(staff.id);
    const held = await noticeHoldTenant(A.tenantId, true);
    expect(held.held).toBeGreaterThanOrEqual(1);
    expect(await heldAt(A, c.id)).not.toBeNull();
    expect(await feedSigns(A, c)).toBe(false);
    // A copy of the held copy is refused too.
    flag(true);
    await expect(copyInto(A, c.id, "community_media")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    // The acknowledgement: the next sweep restores it, nothing deleted.
    waiting.delete(staff.id);
    const back = await noticeHoldTenant(A.tenantId, true);
    expect(back.restored).toBeGreaterThanOrEqual(1);
    expect(await heldAt(A, c.id)).toBeNull();
    expect(await feedSigns(A, c)).toBe(true);
  });

  it("the flag turned off releases every hold; no answer changes nothing", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    waiting.add(staff.id);
    await noticeHoldTenant(A.tenantId, true);
    expect(await heldAt(A, c.id)).not.toBeNull();
    await noticeHoldTenant(A.tenantId, null);
    expect(await heldAt(A, c.id)).not.toBeNull();
    await noticeHoldTenant(A.tenantId, false);
    expect(await heldAt(A, c.id)).toBeNull();
  });

  it("audits hold and restore with ids only", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    const sent = vi.spyOn(auditRecorded, "publish");
    waiting.add(staff.id);
    await noticeHoldTenant(A.tenantId, true);
    waiting.delete(staff.id);
    await noticeHoldTenant(A.tenantId, true);
    const mine = sent.mock.calls
      .map(([m]) => m)
      .filter((m) => m.target.id === c.id && m.action.startsWith("file.notice_"));
    expect(mine.map((m) => m.action)).toEqual(["file.notice_held", "file.notice_restored"]);
    for (const m of mine) expect(JSON.stringify(m)).not.toContain(FILE_NAME);
  });
});

/*
 * ACA-683 #8d d2: hold by SOURCE photo state. A family-visible copy is held while the staff photo
 * it carries (tracked per source photo id, `staff_photo_source_id`) is not cleared for families:
 * replaced, its staff member left, withdrawn (file gone), or its notice pending; restored only
 * when that reason clears. Written for the test track (not run on box 1).
 */
describe("staff photo copies held by source photo state (ACA-683 #8d d2)", () => {
  /** Staff photos tenancy no longer shows (replaced, rejected, staff member left). */
  const notShown = new Set<string>();
  const flag = (on: boolean) =>
    vi.spyOn(config, "academyCapabilityFlag").mockResolvedValue({ on, source: "store" });

  beforeEach(() => {
    notShown.clear();
    _mediaOwners.check = async (_tenant, purpose, items) =>
      items
        .filter((i) => purpose !== "staff_official_photo" || !notShown.has(i.fileId))
        .map((i) => i.fileId);
    _mediaOwners.noticePending = async () => [];
    vi.spyOn(tenancy, "staffPhotosShown").mockImplementation(async (req) => ({
      fileIds: req.items.filter((i) => !notShown.has(i.fileId)).map((i) => i.fileId),
      noticePending: [],
    }));
  });

  const fileKey = (id: string) => toPublicId("file", fromPublicId("file", id));
  const rowOf = async (w: OpsWorld, id: string) =>
    withTenant(await getOrm(), w.owner, (em) => em.findOneOrFail(FileRow, { id: fileKey(id) }));

  /** A copy of `sourceId` attached to a community post, its 1024 px copy made. */
  async function postedCopy(w: OpsWorld, sourceId: string) {
    const { file } = await files.copyLibraryMedia(
      { idempotencyKey: idem(), fileId: sourceId, purpose: "community_media" },
      { authData: w.owner },
    );
    const postId = newPublicId("communityPost");
    const key = await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: fileKey(file.id) });
      f.variants = ["256", "1024"];
      return f.objectKey;
    });
    for (const v of ["256", "1024"]) await careFiles.upload(variantKey(key, v), Buffer.from("v"));
    await files.attachFiles(
      { fileIds: [file.id], ownerId: postId, readers: [] },
      { authData: w.owner },
    );
    return { id: file.id, postId };
  }

  const held = async (w: OpsWorld, id: string) => (await rowOf(w, id)).noticeHeldAt != null;

  it("records the source photo id on the copy at copy time, and on a copy of the copy", async () => {
    // Only with the flag on (#8d d4, option (b)).
    flag(true);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    expect(String((await rowOf(A, c.id)).staffPhotoSourceId)).toBe(fileKey(staff.id));
    const c2 = await postedCopy(A, c.id);
    expect(String((await rowOf(A, c2.id)).staffPhotoSourceId)).toBe(fileKey(staff.id));
  });

  it("flag off: no source photo id at copy time or from the sweep; on, the sweep records it (#8d d4)", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    expect((await rowOf(A, c.id)).staffPhotoSourceId ?? null).toBeNull();
    await noticeHoldTenant(A.tenantId, false);
    expect((await rowOf(A, c.id)).staffPhotoSourceId ?? null).toBeNull();
    // Turned on while the chain still stands: the sweep records it.
    await noticeHoldTenant(A.tenantId, true);
    expect(String((await rowOf(A, c.id)).staffPhotoSourceId)).toBe(fileKey(staff.id));
  });

  it("a replaced photo's copies are held (reason not_current) and stay held", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    const sent = vi.spyOn(auditRecorded, "publish");
    notShown.add(staff.id); // another photo approved: this file is no longer the current one
    const r = await noticeHoldTenant(A.tenantId, true);
    expect(r.held).toBeGreaterThanOrEqual(1);
    expect(await held(A, c.id)).toBe(true);
    const audit = sent.mock.calls
      .map(([m]) => m)
      .find((m) => m.target.id === c.id && m.action === "file.notice_held");
    expect(audit?.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "reason", after: "not_current" })]),
    );
    expect(JSON.stringify(audit)).not.toContain(FILE_NAME);
    // Copying the copy into a post is refused too.
    flag(true);
    await expect(
      files.copyLibraryMedia(
        { idempotencyKey: idem(), fileId: c.id, purpose: "community_media" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a leaver's copies are held, and restored when they rejoin (cleared by tenancy)", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    notShown.add(staff.id); // left_at set
    await noticeHoldTenant(A.tenantId, true);
    expect(await held(A, c.id)).toBe(true);
    notShown.delete(staff.id); // a staff role again within the leaver window
    const back = await noticeHoldTenant(A.tenantId, true);
    expect(back.restored).toBeGreaterThanOrEqual(1);
    expect(await held(A, c.id)).toBe(false);
  });

  it("a withdrawn photo (file gone) holds every copy down the chain, for good", async () => {
    // The source photo id is recorded at copy time only with the flag on (#8d d4).
    flag(true);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    const c2 = await postedCopy(A, c.id);
    // The staff member removes the photo: its row and objects go.
    await withTenant(await getOrm(), A.owner, (em) =>
      em.nativeDelete(FileRow, { id: fileKey(staff.id) }),
    );
    // Even the middle link going does not lose the source.
    await withTenant(await getOrm(), A.owner, (em) =>
      em.nativeDelete(FileRow, { id: fileKey(c.id) }),
    );
    await noticeHoldTenant(A.tenantId, true);
    expect(await held(A, c2.id)).toBe(true);
    // tenancy cannot make a deleted file current again: still held on the next sweeps.
    await noticeHoldTenant(A.tenantId, true);
    expect(await held(A, c2.id)).toBe(true);
  });

  it("no answer from tenancy changes nothing; the flag off releases", async () => {
    flag(false);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const c = await postedCopy(A, staff.id);
    notShown.add(staff.id);
    await noticeHoldTenant(A.tenantId, true);
    expect(await held(A, c.id)).toBe(true);
    vi.spyOn(tenancy, "staffPhotosShown").mockRejectedValue(new Error("down"));
    notShown.delete(staff.id);
    await noticeHoldTenant(A.tenantId, true);
    expect(await held(A, c.id)).toBe(true);
    await noticeHoldTenant(A.tenantId, false);
    expect(await held(A, c.id)).toBe(false);
  });

  it("another academy's copies are never touched", async () => {
    flag(false);
    const staffB = await seed(B, "staff_official_photo", { ownerId: newPublicId("staff") });
    const cB = await postedCopy(B, staffB.id);
    notShown.add(staffB.id);
    await noticeHoldTenant(A.tenantId, true);
    expect(await held(B, cB.id)).toBe(false);
  });
});

/*
 * ACA-683 #8d d3 (adversarial verify): a library copy into a family-visible slot is compared with
 * the staff photos' content hashes like an upload, so a community photo or goal photo that IS a
 * staff photo not cleared for families (uploaded before it was one, or before the check existed)
 * can't be copied into a post, whatever its chain says. Written for the test track (not run on
 * box 1).
 */
describe("a library copy carrying a staff photo's bytes (ACA-683 #8d d3)", () => {
  const waiting = new Set<string>();
  const flag = (on: boolean) =>
    vi.spyOn(config, "academyCapabilityFlag").mockResolvedValue({ on, source: "store" });

  beforeEach(() => {
    waiting.clear();
    _mediaOwners.noticePending = async (_tenant, items) =>
      items.filter((i) => waiting.has(i.fileId)).map((i) => i.fileId);
    vi.spyOn(tenancy, "staffPhotosShown").mockImplementation(async (req) => ({
      fileIds: req.items.map((i) => i.fileId),
      noticePending: req.items.filter((i) => waiting.has(i.fileId)).map((i) => i.fileId),
    }));
  });

  /** A community photo whose 1024 px copy is byte for byte the staff photo's. */
  async function lookalike(w: OpsWorld, staff: { key: string }) {
    const photo = await seed(w, "community_media");
    const bytes = await careFiles.download(variantKey(staff.key, "1024"));
    await careFiles.upload(variantKey(photo.key, "1024"), Buffer.from(bytes));
    return photo;
  }

  const copyInto = (w: OpsWorld, fileId: string) =>
    files.copyLibraryMedia(
      { idempotencyKey: idem(), fileId, purpose: "community_media" },
      { authData: w.owner },
    );

  it("refuses the copy while the staff photo waits, audited with ids only; allowed once cleared", async () => {
    flag(true);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const photo = await lookalike(A, staff);
    waiting.add(staff.id);
    const sent = vi.spyOn(auditRecorded, "publish");
    await expect(copyInto(A, photo.id)).rejects.toMatchObject({ code: "failed_precondition" });
    const audit = sent.mock.calls
      .map(([m]) => m)
      .find((m) => m.action === "file.staff_photo_match_refused" && m.target.id === photo.id);
    expect(audit?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "matchedStaffPhotos", after: staff.id }),
      ]),
    );
    expect(JSON.stringify(audit)).not.toContain(FILE_NAME);
    waiting.delete(staff.id);
    await expect(copyInto(A, photo.id)).resolves.toBeTruthy();
  });

  it("a withdrawn staff photo's bytes stay refused after its file is gone", async () => {
    flag(true);
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const photo = await lookalike(A, staff);
    // The hash is recorded first (as the upload or the backfill does), then the photo goes.
    await expect(copyInto(A, photo.id)).resolves.toBeTruthy();
    await withTenant(await getOrm(), A.owner, (em) =>
      em.nativeDelete(FileRow, { id: toPublicId("file", fromPublicId("file", staff.id)) }),
    );
    await expect(copyInto(A, photo.id)).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a staff-only slot and the flag off are never checked", async () => {
    const staff = await seed(A, "staff_official_photo", { ownerId: newPublicId("staff") });
    const photo = await lookalike(A, staff);
    waiting.add(staff.id);
    flag(true);
    await expect(
      files.copyLibraryMedia(
        { idempotencyKey: idem(), fileId: photo.id, purpose: "activity_attachment" },
        { authData: A.owner },
      ),
    ).resolves.toBeTruthy();
    flag(false);
    await expect(copyInto(A, photo.id)).resolves.toBeTruthy();
  });
});
