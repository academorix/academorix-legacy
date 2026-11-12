import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { brandAssets, careFiles } from "./bucket";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import { onFileUploaded } from "./scan";

/*
 * `publicBrandAsset`: the public address of an academy's uploaded logo / favicon for the academy
 * website (no signed-in caller). Only a clean `brand_logo` attached to that academy answers.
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
  opts: { scan?: boolean; attach?: boolean } = {},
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
  if (opts.scan !== false)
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
    const scanning = await upload(A, "brand_logo", { scan: false });
    expect(
      (await files.publicBrandAsset({ tenantId: A.tenantId, fileId: scanning.id })).url,
    ).toBeNull();
    const loose = await upload(A, "brand_logo", { attach: false });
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
