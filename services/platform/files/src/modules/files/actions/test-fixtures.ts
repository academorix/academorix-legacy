import { withTenant } from "@academorix/db";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { idem } from "../../../../../service-kit/testing";
import { CREST_VARIANT } from "./academy-crest";
import { variantKey } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Tests only (ACA-1840): an academy logo exactly as a scanned, derived upload leaves it (the row,
 * the original and its variants in the private bucket), attached to the academy as a saved theme
 * attaches it. Built without the `file-uploaded` publish, so no scan or derive subscription races
 * the state a test reads (as public-brand-asset.test.ts does, ACA-2180).
 */

const bytes = Buffer.from("\x89PNG crest");

export interface LogoOptions {
  purpose?: "brand_logo" | "document";
  status?: "clean" | "scanning";
  variants?: string[];
  attach?: boolean;
}

export async function academyLogoForTests(
  w: { tenantId: string; owner: AuthData },
  opts: LogoOptions = {},
): Promise<{ id: string; objectKey: string }> {
  const purpose = opts.purpose ?? "brand_logo";
  const mime = purpose === "brand_logo" ? "image/png" : "application/pdf";
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "crest", mime, sizeBytes: bytes.length },
    { authData: w.owner },
  );
  const variants = opts.variants ?? [CREST_VARIANT, "1024"];
  const objectKey = await withTenant(await getOrm(), w.owner, async (em) => {
    const f = (await em.find(FileRow, { uploadedBy: w.owner.userID })).find(
      (x) => x.id === r.file.id,
    );
    if (!f) throw new Error("the test upload's row is missing");
    f.status = opts.status ?? "clean";
    f.uploadedAt = new Date();
    f.scannedAt = f.status === "clean" ? new Date() : null;
    f.variants = variants;
    return f.objectKey;
  });
  await careFiles.upload(objectKey, bytes, { contentType: mime });
  for (const v of variants)
    await careFiles.upload(variantKey(objectKey, v), bytes, { contentType: "image/webp" });
  if (opts.attach !== false)
    await files.attachFiles(
      { fileIds: [r.file.id], ownerId: w.tenantId, readers: [] },
      { authData: w.owner },
    );
  return { id: r.file.id, objectKey };
}

/** Takes a logo down (ACA-893): signed for nobody from then on. */
export async function hideFileForTests(w: { owner: AuthData }, fileId: string): Promise<void> {
  await withTenant(await getOrm(), w.owner, async (em) => {
    const f = (await em.find(FileRow, { uploadedBy: w.owner.userID })).find((x) => x.id === fileId);
    if (!f) throw new Error("the test file's row is missing");
    f.hiddenAt = new Date();
  });
}
