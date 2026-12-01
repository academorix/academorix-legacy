import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, files, tenancy } from "~encore/clients";

import { idem } from "../../../../../service-kit/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { backfillStaffPhotoHashes, noteStaffPhotoHash } from "../actions/staff-photo-hashes";
import { ORIGINAL } from "../actions/staff-photo-hash";
import { storeUpload } from "../actions/upload.action";

/*
 * ACA-683 promotion #8d (d1), behind `staffPhoto.hideUnacknowledgedPublished`: an upload into a
 * slot families see that is the same image (decoded pixels) as a staff photo not cleared for them
 * is refused at `completeUpload`, audited with ids only, and nothing of it is kept. Encore cases:
 * written for the test track (not run on box 1). The pure rules are in staff-photo-hash.test.ts.
 */

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("sph");
  B = await opsWorld("spi");
});

afterEach(() => {
  vi.restoreAllMocks();
});

const W = 24;
const H = 16;
const picture = (seed: number) => {
  const b = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    b[i * 4] = (i * 7 + seed) % 256;
    b[i * 4 + 1] = (i * 13 + seed * 3) % 256;
    b[i * 4 + 2] = (i * 29 + seed * 5) % 256;
    b[i * 4 + 3] = 255;
  }
  return sharp(b, { raw: { width: W, height: H, channels: 4 } });
};

/** The flag as the platform store answers it; tenancy's notice state per staff photo file. */
function world(opts: { flag: boolean; cleared?: string[] }) {
  vi.spyOn(config, "academyCapabilityFlag").mockResolvedValue({
    on: opts.flag,
    source: "store",
  } as never);
  const cleared = new Set(opts.cleared ?? []);
  vi.spyOn(tenancy, "staffPhotosShown").mockImplementation(async (req) => ({
    fileIds: req.items.filter((i) => cleared.has(i.fileId)).map((i) => i.fileId),
    noticePending: [],
  }));
}

/** A staff photo of `w`: uploaded, completed (its hash recorded) and attached to a staff record. */
async function staffPhoto(w: OpsWorld, bytes: Buffer, attach = true) {
  const id = await upload(w, "staff_official_photo", bytes, "image/png");
  if (attach)
    await files.attachFiles(
      { fileIds: [id], ownerId: newPublicId("staff"), readers: [] },
      { authData: w.owner },
    );
  return id;
}

/** Upload `bytes` as `purpose` the way a client does; returns the file id once completed. */
async function upload(w: OpsWorld, purpose: string, bytes: Buffer, mime: string) {
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "photo", mime, sizeBytes: bytes.length },
    { authData: w.owner },
  );
  expect((await storeUpload(r.uploadUrl!.split("/").pop()!, mime, bytes)).status).toBe(200);
  await files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: w.owner });
  return r.file.id;
}

const fileRow = async (w: OpsWorld, id: string) =>
  withTenant(await getOrm(), w.owner, (em) => em.findOne(FileRow, { id: id as never }));

describe("staff photo content match (ACA-683 #8d)", () => {
  it("the same file as a pending staff photo is refused, and nothing is kept", async () => {
    world({ flag: true });
    const png = await picture(1).png().toBuffer();
    const staff = await staffPhoto(A, png);
    const sent = vi.spyOn(auditRecorded, "publish");
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "community_media",
        name: "p.png",
        mime: "image/png",
        sizeBytes: png.length,
      },
      { authData: A.owner },
    );
    await storeUpload(r.uploadUrl!.split("/").pop()!, "image/png", png);
    await expect(
      files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await fileRow(A, r.file.id)).toBeNull();
    const key = `${fromPublicId("tenant", A.tenantId)}/${fromPublicId("file", r.file.id)}`;
    expect(await careFiles.exists(key)).toBe(false);
    const audit = sent.mock.calls
      .map(([m]) => m)
      .find((m) => m.action === "file.staff_photo_match_refused");
    expect(audit?.target.id).toBe(r.file.id);
    expect(JSON.stringify(audit)).toContain(staff);
    // Ids only: never a hash or a file name.
    expect(JSON.stringify(audit)).not.toMatch(/px1:|[0-9a-f]{64}/);
  });

  it("a re-encoded file with the same pixels is refused", async () => {
    world({ flag: true });
    const png = await picture(2).png({ compressionLevel: 9 }).toBuffer();
    await staffPhoto(A, png);
    const webp = await sharp(png).webp({ lossless: true }).toBuffer();
    await expect(upload(A, "community_media", webp, "image/webp")).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("a different image is allowed", async () => {
    world({ flag: true });
    await staffPhoto(A, await picture(3).png().toBuffer());
    const id = await upload(A, "community_media", await picture(4).png().toBuffer(), "image/png");
    expect((await fileRow(A, id))?.status).toBe("scanning");
  });

  it("flag off means no check", async () => {
    world({ flag: false });
    const png = await picture(5).png().toBuffer();
    await staffPhoto(A, png);
    const id = await upload(A, "community_media", png, "image/png");
    expect(await fileRow(A, id)).not.toBeNull();
  });

  it("a withdrawn staff photo (file deleted) still refuses; a shown, acknowledged one allows", async () => {
    world({ flag: true });
    const gone = await picture(6).png().toBuffer();
    const goneId = await staffPhoto(A, gone);
    await withTenant(await getOrm(), A.owner, (em) =>
      em.nativeDelete(FileRow, { id: goneId as never }),
    );
    await expect(upload(A, "community_media", gone, "image/png")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    const shown = await picture(7).png().toBuffer();
    const shownId = await staffPhoto(A, shown);
    world({ flag: true, cleared: [shownId] });
    expect(await upload(A, "community_media", shown, "image/png")).toBeTruthy();
  });

  it("staff-only slots are never checked; other academies' staff photos never match", async () => {
    world({ flag: true });
    const png = await picture(8).png().toBuffer();
    await staffPhoto(A, png);
    expect(await upload(A, "activity_attachment", png, "image/png")).toBeTruthy();
    expect(await upload(B, "community_media", png, "image/png")).toBeTruthy();
  });

  it("the backfill hashes a staff photo that has none, under its academy", async () => {
    world({ flag: true });
    const png = await picture(9).png().toBuffer();
    const id = await staffPhoto(A, png);
    await withTenant(await getOrm(), A.owner, (em) =>
      em.execute(`DELETE FROM staff_photo_hashes WHERE file_id = ?::uuid`, [
        fromPublicId("file", id),
      ]),
    );
    const r = await backfillStaffPhotoHashes();
    expect(r.hashed).toBeGreaterThan(0);
    await expect(upload(A, "community_media", png, "image/png")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    // Recording again is a no-op (the row is kept).
    await noteStaffPhotoHash(A.tenantId, id, ORIGINAL, png, "image/png");
  });
});

/*
 * ACA-683 #8d d4 (CTO ruling 0 + option (b)): flag off = no processing. A staff photo uploaded with
 * the flag off keeps no hash, the backfill and `noteStaffPhotoHash` write nothing; once the flag is
 * on, the backfill covers it. Written for the test track (not run on box 1); the pure proof (zero
 * reads, zero rows, per path) is staff-photo-hash-gate.test.ts.
 */
describe("flag off = no staff photo hash (ACA-683 #8d d4)", () => {
  const rowsOf = async (w: OpsWorld, id: string) =>
    withTenant(await getOrm(), w.owner, (em) =>
      em.execute<{ variant: string }[]>(
        `SELECT variant FROM staff_photo_hashes WHERE file_id = ?::uuid`,
        [fromPublicId("file", id)],
      ),
    );

  it("uploaded, noted and backfilled with the flag off: no row; turned on, the backfill hashes it", async () => {
    world({ flag: false });
    const png = await picture(10).png().toBuffer();
    const id = await staffPhoto(A, png);
    expect(await rowsOf(A, id)).toEqual([]);
    expect(await backfillStaffPhotoHashes()).toEqual({ tenants: 0, hashed: 0, incomplete: 0 });
    await noteStaffPhotoHash(A.tenantId, id, ORIGINAL, png, "image/png");
    expect(await rowsOf(A, id)).toEqual([]);
    world({ flag: true });
    expect((await backfillStaffPhotoHashes()).hashed).toBeGreaterThan(0);
    expect((await rowsOf(A, id)).length).toBeGreaterThan(0);
  });
});

/*
 * ACA-683 #8d d4b (CTO 1 Dec): the flag is read per academy. Academy A on is active, academy B off
 * stays inert (no hash row, no refusal). Written for the test track (not run on box 1).
 */
describe("the staff photo flag per academy (ACA-683 #8d d4b)", () => {
  it("academy A on records and refuses; academy B off records nothing and refuses nothing", async () => {
    vi.spyOn(config, "academyCapabilityFlag").mockImplementation(async (req) => ({
      on: req.tenantId === A.tenantId,
      source: "store",
    }));
    vi.spyOn(tenancy, "staffPhotosShown").mockResolvedValue({ fileIds: [], noticePending: [] });
    const rows = async (w: OpsWorld, id: string) =>
      withTenant(await getOrm(), w.owner, (em) =>
        em.execute<{ variant: string }[]>(
          `SELECT variant FROM staff_photo_hashes WHERE file_id = ?::uuid`,
          [fromPublicId("file", id)],
        ),
      );
    const png = await picture(11).png().toBuffer();
    const inA = await staffPhoto(A, png);
    const inB = await staffPhoto(B, png);
    expect((await rows(A, inA)).length).toBeGreaterThan(0);
    expect(await rows(B, inB)).toEqual([]);
    await expect(upload(A, "community_media", png, "image/png")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    expect(await upload(B, "community_media", png, "image/png")).toBeTruthy();
  });
});
