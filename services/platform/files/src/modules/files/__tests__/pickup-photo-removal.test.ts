import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Backlog 0.17: a pickup photo (special category) is a strict removal purpose, like the staff
 * official photo. A failed object deletion is reported, not logged and dropped: every row stays,
 * so safety's account erasure rolls back and its redelivery retries; the retry finishes because
 * an object already gone counts as removed.
 */

const as = (a: AuthData) => ({ authData: a });

let uploader: AuthData;
let tenantId: string;

/** A clean pickup photo with stored bytes, attached to `owner`. */
async function photo(owner: string, variants: string[] = []) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "pickup_photo",
      name: "face.png",
      mime: "image/png",
      sizeBytes: 5,
    },
    as(uploader),
  );
  const key = `${fromPublicId("tenant", tenantId)}/${fromPublicId("file", r.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await withTenant(await getOrm(), uploader, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = "clean";
    row.variants = variants;
  });
  await files.attachFiles({ fileIds: [r.file.id], ownerId: owner, readers: [] }, as(uploader));
  return { id: r.file.id, key };
}

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "ppr group",
    slug: testSlug("ppr"),
    name: "ppr academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  tenantId = t.tenantId;
  uploader = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
});

describe("pickup_photo removal is strict", () => {
  it("a failed object deletion is reported and the file stays for a retry", async () => {
    const owner = newPublicId("pickupAuthorisation");
    const { id, key } = await photo(owner);
    const remove = vi.spyOn(careFiles, "remove").mockRejectedValue(new Error("bucket unavailable"));
    const req = { ownerId: owner, purpose: "pickup_photo", fileIds: [id] };
    await expect(files.removeOwnedFiles(req, as(uploader))).rejects.toBeTruthy();
    // Nothing dropped: the row and the object are both still there.
    expect((await files.fileInfo({ fileIds: [id] }, as(uploader))).files).toHaveLength(1);
    remove.mockRestore();
    expect(await careFiles.exists(key)).toBe(true);
    // The retry removes the object and the row.
    expect(await files.removeOwnedFiles(req, as(uploader))).toEqual({ removed: 1 });
    expect((await files.fileInfo({ fileIds: [id] }, as(uploader))).files).toHaveLength(0);
    expect(await careFiles.exists(key)).toBe(false);
  });

  it("a failed variant deletion is reported too; the retry finds the original gone and finishes", async () => {
    const owner = newPublicId("pickupAuthorisation");
    const { id } = await photo(owner, ["256", "1024"]);
    vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      if (k.endsWith("/v/1024")) throw new Error("bucket unavailable");
    });
    const req = { ownerId: owner, purpose: "pickup_photo", fileIds: [id] };
    await expect(files.removeOwnedFiles(req, as(uploader))).rejects.toBeTruthy();
    expect((await files.fileInfo({ fileIds: [id] }, as(uploader))).files).toHaveLength(1);
    vi.restoreAllMocks();
    expect(await files.removeOwnedFiles(req, as(uploader))).toEqual({ removed: 1 });
    expect((await files.fileInfo({ fileIds: [id] }, as(uploader))).files).toHaveLength(0);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
