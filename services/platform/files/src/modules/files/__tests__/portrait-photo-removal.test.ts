import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * ACA-867 (CTO 2 Dec 2026): a child's Media day reference photo and the academy's kit photos are
 * strict removal purposes. A failed bucket delete keeps the row (`removing`) until the object is
 * really gone; mediaday's retention sweep retries it with backoff, and the retry finishes because an
 * object already gone counts as removed.
 */

const as = (a: AuthData) => ({ authData: a });

let uploader: AuthData;
let tenantId: string;

/** A clean Media day photo of `purpose` with stored bytes, attached to `owner` (the athlete). */
async function photo(purpose: string, owner: string) {
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "photo.png", mime: "image/png", sizeBytes: 5 },
    as(uploader),
  );
  const key = `${fromPublicId("tenant", tenantId)}/${fromPublicId("file", r.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await withTenant(await getOrm(), uploader, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = "clean";
  });
  await files.attachFiles({ fileIds: [r.file.id], ownerId: owner, readers: [] }, as(uploader));
  return { id: r.file.id, key };
}

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "mdr group",
    slug: testSlug("mdr"),
    name: "mdr academy",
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

describe.each(["portrait_reference", "portrait_kit"])("%s removal is strict", (purpose) => {
  it("bucket delete fails: row kept; the retry succeeds: row and object gone", async () => {
    const owner = newPublicId("athlete");
    const { id, key } = await photo(purpose, owner);
    const remove = vi.spyOn(careFiles, "remove").mockRejectedValue(new Error("bucket unavailable"));
    const req = { ownerId: owner, purpose, fileIds: [id] };
    await expect(files.removeOwnedFiles(req, as(uploader))).rejects.toBeTruthy();
    // Nothing dropped: the row (marked removing) and the object are both still there.
    const kept = await withTenant(await getOrm(), uploader, (em) =>
      em.findOne(FileRow, { id: id as never }),
    );
    expect(kept?.status).toBe("removing");
    remove.mockRestore();
    expect(await careFiles.exists(key)).toBe(true);
    // The retry removes the object and the row.
    expect(await files.removeOwnedFiles(req, as(uploader))).toEqual({ removed: 1 });
    expect((await files.fileInfo({ fileIds: [id] }, as(uploader))).files).toHaveLength(0);
    expect(await careFiles.exists(key)).toBe(false);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
