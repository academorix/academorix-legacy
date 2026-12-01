import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { brandAssets, careFiles } from "../../files/services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { applyVerdict, enqueueScan, onFileUploaded } from "../../files/actions/scan.action";

/*
 * `publicBrandAsset`: the public address of an academy's uploaded logo / favicon for the academy
 * website (no signed-in caller). Only a clean `brand_logo` attached to that academy answers.
 *
 * ACA-2180: `encore test` delivers Pub/Sub asynchronously, so `completeUpload`'s `file-uploaded`
 * event reaches the real `files-virus-scan` subscription, which scans the logo clean on its own.
 * A "still scanning" logo built through `completeUpload` was clean by the time it was read on a
 * runner where that delivery won the race (box 2), and the test saw a URL for a file that was, by
 * then, rightly clean and attached. The scanning logo is now built exactly as `completeUpload`
 * leaves it (row + queue + object) without the publish, and each case asserts the state it reads.
 */

let A: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  A = await opsWorld("pba");
  B = await opsWorld("pbb");
});

async function upload(
  w: OpsWorld,
  purpose: "brand_logo" | "document",
  opts: { attach?: boolean } = {},
) {
  const bytes = purpose === "brand_logo" ? Buffer.from("\x89PNG icon") : Buffer.from("%PDF-1.4");
  const mime = purpose === "brand_logo" ? "image/png" : "application/pdf";
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "f", mime, sizeBytes: bytes.length },
    { authData: w.owner },
  );
  const row = await withTenant(await getOrm(), w.owner, (em) =>
    em.findOneOrFail(FileRow, { id: r.file.id as never }),
  );
  await careFiles.upload(row.objectKey, bytes, { contentType: mime });
  await files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: w.owner });
  if (opts.attach !== false && purpose === "brand_logo")
    await files.attachFiles(
      { fileIds: [r.file.id], ownerId: w.tenantId, readers: [] },
      { authData: w.owner },
    );
  await onFileUploaded({
    version: 1,
    dedupeKey: `pba-${r.file.id}`,
    tenantId: w.tenantId,
    fileId: r.file.id,
    purpose,
    ownerId: opts.attach === false ? null : w.tenantId,
    mime,
    sizeBytes: bytes.length,
    occurredAt: new Date().toISOString(),
  });
  return { id: r.file.id, objectKey: row.objectKey };
}

/**
 * An academy logo attached to its academy and still `scanning`: the row, queue entry and object
 * `completeUpload` leaves, without the `file-uploaded` publish, so no subscription can decide it.
 */
async function scanningLogo(w: OpsWorld) {
  const bytes = Buffer.from("\x89PNG icon");
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "brand_logo",
      name: "f",
      mime: "image/png",
      sizeBytes: bytes.length,
    },
    { authData: w.owner },
  );
  const objectKey = await withTenant(await getOrm(), w.owner, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    f.status = "scanning";
    f.uploadedAt = new Date();
    return f.objectKey;
  });
  await careFiles.upload(objectKey, bytes, { contentType: "image/png" });
  await enqueueScan(w.tenantId, r.file.id, objectKey);
  await files.attachFiles(
    { fileIds: [r.file.id], ownerId: w.tenantId, readers: [] },
    { authData: w.owner },
  );
  return { id: r.file.id, objectKey };
}

const rowOf = async (w: OpsWorld, id: string) =>
  withTenant(await getOrm(), w.owner, (em) => em.findOneOrFail(FileRow, { id: id as never }));

describe("public brand asset", () => {
  it("a clean logo attached to the academy answers its public brand-assets address", async () => {
    const f = await upload(A, "brand_logo");
    const { url } = await files.publicBrandAsset({ tenantId: A.tenantId, fileId: f.id });
    expect(url).toBe(brandAssets.publicUrl(f.objectKey));
  });

  it("another academy's tenant gets nothing for the same file", async () => {
    const f = await upload(A, "brand_logo");
    expect((await files.publicBrandAsset({ tenantId: B.tenantId, fileId: f.id })).url).toBeNull();
  });

  it("a logo still being scanned, or never attached, has no public address", async () => {
    const scanning = await scanningLogo(A);
    const before = await rowOf(A, scanning.id);
    expect(before.status).toBe("scanning");
    expect(before.ownerId).toBe(A.tenantId);
    expect(
      (await files.publicBrandAsset({ tenantId: A.tenantId, fileId: scanning.id })).url,
    ).toBeNull();
    expect(await brandAssets.exists(scanning.objectKey)).toBe(false);
    // The scan is the only gate: the same attached logo answers once its verdict is clean.
    await applyVerdict(A.tenantId, scanning.id, "clean", "local");
    expect((await files.publicBrandAsset({ tenantId: A.tenantId, fileId: scanning.id })).url).toBe(
      brandAssets.publicUrl(scanning.objectKey),
    );

    const loose = await upload(A, "brand_logo", { attach: false });
    const looseRow = await rowOf(A, loose.id);
    expect(looseRow.status).toBe("clean");
    expect(looseRow.ownerId).toBeNull();
    expect(
      (await files.publicBrandAsset({ tenantId: A.tenantId, fileId: loose.id })).url,
    ).toBeNull();
  });

  it("no other purpose ever answers, and malformed refs are null, not errors", async () => {
    const doc = await upload(A, "document");
    expect((await files.publicBrandAsset({ tenantId: A.tenantId, fileId: doc.id })).url).toBeNull();
    for (const fileId of ["", "https://x.example/a.png", "fil_nope", "ten_x"])
      expect((await files.publicBrandAsset({ tenantId: A.tenantId, fileId })).url).toBeNull();
    expect((await files.publicBrandAsset({ tenantId: "nope", fileId: doc.id })).url).toBeNull();
  });
});
