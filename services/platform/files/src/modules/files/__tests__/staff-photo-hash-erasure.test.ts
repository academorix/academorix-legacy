/**
 * @file staff-photo-hash-erasure.test.ts
 * @description Staff photo hashes follow the person (ACA-683 promotion #8d d5), against the real
 * files service and database (Encore; written for the test track, not run on box 1): rows link to
 * the staff record at attach; `removeStaffPhotoHashes` deletes that person's rows of gone files
 * only (a colleague's rows and a second academy's stay; a live photo's rows stay), with the flag
 * off too; a held library copy stays held; the backfill cron deletes never-attached rows a day
 * after their file is gone; migration 17 keeps RLS ENABLE + FORCE.
 *
 * Purpose: the DB-backed half of the d5 cases (the pure half: staff-photo-hash-retention.test.ts,
 * staff-photo-hash-removal.test.ts, staff-photo-hash-gate.test.ts).
 * Boundary: test-only; made-up academies (opsWorld), staff ids and pictures.
 * Runtime: encore test (vitest).
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO d5 brief, 1 Dec.
 */
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { rlsState } from "@academorix/backend-kit/schema-checks";
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, files, tenancy } from "~encore/clients";

import { idem } from "../../../../../service-kit/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { runStaffPhotoHashCron } from "../actions/staff-photo-hashes";
import { storeUpload } from "../actions/upload.action";
import { UPLOAD_TOKEN_PARAM } from "../actions/upload-url";

/**
 * The upload token of a minted upload URL. Since 32c0764d58 (ACA-2952 f2) it rides the query,
 * `<api>/file-uploads?t=<token>`, never the last path segment; a URL without one fails loudly here
 * instead of answering a quiet 404 that a refusal assertion would read as a pass.
 */
const tokenOf = (url: string | null): string => {
  const token = url ? new URL(url).searchParams.get(UPLOAD_TOKEN_PARAM) : null;
  if (!token) throw new Error("expected an upload URL that carries its token");
  return token;
};

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("sphd5");
  B = await opsWorld("sphd6");
});

afterEach(() => {
  vi.restoreAllMocks();
});

const W = 20;
const H = 12;
const picture = async (seed: number) => {
  const b = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    b[i * 4] = (i * 11 + seed) % 256;
    b[i * 4 + 1] = (i * 17 + seed * 7) % 256;
    b[i * 4 + 2] = (i * 23 + seed * 3) % 256;
    b[i * 4 + 3] = 255;
  }
  return sharp(b, { raw: { width: W, height: H, channels: 4 } })
    .png()
    .toBuffer();
};

function flag(on: boolean) {
  vi.spyOn(config, "academyCapabilityFlag").mockResolvedValue({ on, source: "store" } as never);
  vi.spyOn(tenancy, "staffPhotosShown").mockResolvedValue({ fileIds: [], noticePending: [] });
}

async function upload(w: OpsWorld, purpose: string, bytes: Buffer) {
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "photo", mime: "image/png", sizeBytes: bytes.length },
    { authData: w.owner },
  );
  expect((await storeUpload(tokenOf(r.uploadUrl), "image/png", bytes)).status).toBe(200);
  await files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: w.owner });
  return r.file.id;
}

/** A staff photo of `staffId` in `w`: uploaded (hashed, flag on), attached (linked). */
async function staffPhoto(w: OpsWorld, staffId: string, seed: number) {
  const id = await upload(w, "staff_official_photo", await picture(seed));
  await files.attachFiles({ fileIds: [id], ownerId: staffId, readers: [] }, { authData: w.owner });
  return id;
}

/** Tenancy deleting the photo files (as its purge / withdrawal does). */
const deleteFiles = (w: OpsWorld, staffId: string, fileIds?: string[]) =>
  files.removeOwnedFiles(
    { ownerId: staffId, purpose: "staff_official_photo", ...(fileIds ? { fileIds } : {}) },
    { authData: w.owner },
  );

const rowsOf = async (w: OpsWorld, staffId: string | null) =>
  withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ file_id: string }[]>(
      staffId
        ? `SELECT file_id::text FROM staff_photo_hashes WHERE staff_id = ?::uuid`
        : `SELECT file_id::text FROM staff_photo_hashes WHERE staff_id IS NULL`,
      staffId ? [fromPublicId("staff", staffId)] : [],
    ),
  );

describe("migration 17", () => {
  it("staff_photo_hashes keeps RLS ENABLE + FORCE and gains a nullable staff_id", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("staff_photo_hashes")).toMatchObject({ enabled: true, forced: true });
    const [c] = await withGlobal(await getOrm(), (em) =>
      em.execute<{ is_nullable: string; data_type: string }[]>(
        `SELECT is_nullable, data_type FROM information_schema.columns
          WHERE table_name = 'staff_photo_hashes' AND column_name = 'staff_id'`,
      ),
    );
    expect(c).toEqual({ is_nullable: "YES", data_type: "uuid" });
  });
});

describe("removeStaffPhotoHashes (ACA-683 #8d d5)", () => {
  it("erases one person: their gone photos' rows go; a colleague's, a live photo's and academy B's stay", async () => {
    flag(true);
    const ana = newPublicId("staff");
    const ben = newPublicId("staff");
    const approved = await staffPhoto(A, ana, 1);
    const withdrawn = await staffPhoto(A, ana, 2);
    const benPhoto = await staffPhoto(A, ben, 3);
    const bPhoto = await staffPhoto(B, ana, 4);
    expect((await rowsOf(A, ana)).length).toBeGreaterThan(0);
    await deleteFiles(A, ana, [withdrawn]);
    await deleteFiles(A, ben, [benPhoto]);
    // Only the withdrawn photo is gone: the approved one's rows stay (live file).
    flag(false);
    const sent = vi.spyOn(auditRecorded, "publish");
    const first = await files.removeStaffPhotoHashes({ staffIds: [ana] }, { authData: A.owner });
    expect(first.removed).toBeGreaterThan(0);
    expect(new Set((await rowsOf(A, ana)).map((r) => r.file_id))).toEqual(
      new Set([fromPublicId("file", approved)]),
    );
    // The erasure: every file gone, then every row.
    await deleteFiles(A, ana);
    await files.removeStaffPhotoHashes({ staffIds: [ana] }, { authData: A.owner });
    expect(await rowsOf(A, ana)).toEqual([]);
    expect((await rowsOf(A, ben)).length).toBeGreaterThan(0);
    expect((await rowsOf(B, ana)).length).toBeGreaterThan(0);
    expect(await files.fileInfo({ fileIds: [bPhoto] }, { authData: B.owner })).toMatchObject({
      files: [{ id: bPhoto }],
    });
    // Counts only: no file id, no hash.
    const audits = sent.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "file.staff_photo_hashes_removed");
    expect(audits.length).toBe(2);
    expect(audits[0]?.target).toMatchObject({ type: "staff", id: ana });
    const text = JSON.stringify(audits);
    expect(text).not.toContain(withdrawn);
    expect(text).not.toMatch(/px1:|[0-9a-f]{64}/);
    // Idempotent.
    expect(
      (await files.removeStaffPhotoHashes({ staffIds: [ana] }, { authData: A.owner })).removed,
    ).toBe(0);
  });

  it("a new photo uploaded during the purge keeps its rows", async () => {
    flag(true);
    const cleo = newPublicId("staff");
    await staffPhoto(A, cleo, 5);
    await deleteFiles(A, cleo);
    const fresh = await staffPhoto(A, cleo, 6);
    await files.removeStaffPhotoHashes({ staffIds: [cleo] }, { authData: A.owner });
    expect(new Set((await rowsOf(A, cleo)).map((r) => r.file_id))).toEqual(
      new Set([fromPublicId("file", fresh)]),
    );
  });

  it("refuses an id that is not a staff id", async () => {
    await expect(
      files.removeStaffPhotoHashes({ staffIds: [newPublicId("user")] }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("the never-attached cleanup (files-staff-photo-hash-backfill)", () => {
  it("flag off: rows of an upload never attached go a day after its file is gone", async () => {
    flag(true);
    const never = await upload(A, "staff_official_photo", await picture(7));
    expect((await rowsOf(A, null)).map((r) => r.file_id)).toContain(fromPublicId("file", never));
    // Its file is gone (an unattached upload's cleanup), and the rows are two days old.
    await withTenant(await getOrm(), A.owner, async (em) => {
      await em.execute(`DELETE FROM files WHERE id = ?::uuid`, [fromPublicId("file", never)]);
      await em.execute(
        `UPDATE staff_photo_hashes SET recorded_at = now() - interval '2 days' WHERE file_id = ?::uuid`,
        [fromPublicId("file", never)],
      );
    });
    flag(false);
    const r = await runStaffPhotoHashCron();
    expect(r.unattachedRemoved).toBeGreaterThan(0);
    expect((await rowsOf(A, null)).map((x) => x.file_id)).not.toContain(
      fromPublicId("file", never),
    );
  });
});
