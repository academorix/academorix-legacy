import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { careFiles } from "../modules/files/services/bucket";
import { isDerivable } from "../modules/images/listeners/derive";
import { FileRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * The `staff_official_photo` purpose (2026-11-14): tenancy owns the read rule. Once attached to a
 * staff record the photo is never downloadable through the generic route by anyone but its
 * uploader, and `ownedFileUrl` signs only a derived copy (never the original).
 */

const as = (a: AuthData) => ({ authData: a });
const STAFF_ID = newPublicId("staff");

let uploader: AuthData;
let colleague: AuthData;
let owner: AuthData;

async function photo(
  variants: string[],
  purpose = "staff_official_photo",
  ownerId: string = STAFF_ID,
) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose,
      name: "me.png",
      mime: "image/png",
      sizeBytes: 4,
    },
    as(uploader),
  );
  await withTenant(await getOrm(), uploader, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = "clean";
    row.variants = variants;
  });
  await files.attachFiles({ fileIds: [r.file.id], ownerId, readers: [] }, as(uploader));
  return r.file.id;
}

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "sfp group",
    slug: testSlug("sfp"),
    name: "sfp academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  uploader = authAs({ tenantID: t.tenantId, grants: [grant("front_desk", t.rootPath)] });
  colleague = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
});

describe("staff_official_photo", () => {
  it("is derived (EXIF-free copies) like the other photo purposes", () => {
    expect(isDerivable({ purpose: "staff_official_photo", mime: "image/jpeg" })).toBe(true);
    expect(isDerivable({ purpose: "staff_official_photo", mime: "application/pdf" })).toBe(false);
  });

  it("is never downloadable through downloadUrl except by its uploader", async () => {
    const id = await photo(["256", "1024"]);
    for (const who of [colleague, owner])
      await expect(files.downloadUrl({ fileId: id }, as(who))).rejects.toMatchObject({
        code: "not_found",
      });
    expect(
      (await files.downloadUrl({ fileId: id, variant: "256" }, as(uploader))).url,
    ).toBeTruthy();
  });

  it("ownedFileUrl signs a derived copy only, never the original", async () => {
    const id = await photo(["256", "1024"]);
    const req = { fileId: id, ownerId: STAFF_ID, purpose: "staff_official_photo" };
    await expect(files.ownedFileUrl(req, as(owner))).rejects.toMatchObject({
      code: "failed_precondition",
    });
    expect((await files.ownedFileUrl({ ...req, variant: "256" }, as(owner))).url).toBeTruthy();
    const bare = await photo([]);
    await expect(
      files.ownedFileUrl({ ...req, fileId: bare, variant: "256" }, as(owner)),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const batch = await files.ownedFileUrls(
      {
        items: [
          { fileId: id, ownerId: STAFF_ID },
          { fileId: bare, ownerId: STAFF_ID },
        ],
        purpose: "staff_official_photo",
        variant: "1024",
      },
      as(owner),
    );
    expect(batch.urls.map((u) => u.fileId)).toEqual([id]);
  });

  it("belongs to one staff record for good: attaching it to another is refused", async () => {
    const id = await photo(["256", "1024"]);
    const other = newPublicId("staff");
    await expect(
      files.attachFiles({ fileIds: [id], ownerId: other, readers: [] }, as(uploader)),
    ).rejects.toMatchObject({ code: "not_found" });
    // The first record still signs it; attaching again to the same record is fine.
    await files.attachFiles({ fileIds: [id], ownerId: STAFF_ID, readers: [] }, as(uploader));
    const req = { fileId: id, ownerId: STAFF_ID, purpose: "staff_official_photo", variant: "256" };
    expect((await files.ownedFileUrl(req, as(owner))).url).toBeTruthy();
  });

  it("a failed object deletion is reported and the file stays for a retry", async () => {
    const id = await photo(["256", "1024"]);
    const remove = vi.spyOn(careFiles, "remove");
    remove.mockImplementation(async (key: string) => {
      if (key.endsWith("/v/1024")) throw new Error("bucket unavailable");
    });
    await expect(
      files.removeOwnedFiles(
        { ownerId: STAFF_ID, purpose: "staff_official_photo", fileIds: [id] },
        as(owner),
      ),
    ).rejects.toBeTruthy();
    expect((await files.fileInfo({ fileIds: [id] }, as(owner))).files).toHaveLength(1);
    // The retry finds the original already gone (not found counts as done) and finishes.
    remove.mockRestore();
    expect(
      await files.removeOwnedFiles(
        { ownerId: STAFF_ID, purpose: "staff_official_photo", fileIds: [id] },
        as(owner),
      ),
    ).toEqual({ removed: 1 });
    expect((await files.fileInfo({ fileIds: [id] }, as(owner))).files).toHaveLength(0);
  });

  it("other purposes keep their best-effort removal (unchanged)", async () => {
    const owner2 = newPublicId("staff");
    await photo(["256"], "profile_photo", owner2);
    vi.spyOn(careFiles, "remove").mockRejectedValue(new Error("bucket unavailable"));
    expect(
      await files.removeOwnedFiles({ ownerId: owner2, purpose: "profile_photo" }, as(owner)),
    ).toEqual({ removed: 1 });
  });
});

describe("pickup_photo removal is strict too (0.17, ACA-826)", () => {
  it("a failed object deletion is reported and the photo stays for a retry", async () => {
    const pickupId = newPublicId("pickupAuthorisation");
    const id = await photo(["256"], "pickup_photo", pickupId);
    const remove = vi.spyOn(careFiles, "remove");
    remove.mockImplementation(async (key: string) => {
      if (key.endsWith("/v/256")) throw new Error("bucket unavailable");
    });
    await expect(
      files.removeOwnedFiles(
        { ownerId: pickupId, purpose: "pickup_photo", fileIds: [id] },
        as(owner),
      ),
    ).rejects.toBeTruthy();
    expect((await files.fileInfo({ fileIds: [id] }, as(owner))).files).toHaveLength(1);
    // The retry finds the original already gone (not found counts as done) and finishes.
    remove.mockRestore();
    expect(
      await files.removeOwnedFiles(
        { ownerId: pickupId, purpose: "pickup_photo", fileIds: [id] },
        as(owner),
      ),
    ).toEqual({ removed: 1 });
    expect((await files.fileInfo({ fileIds: [id] }, as(owner))).files).toHaveLength(0);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
