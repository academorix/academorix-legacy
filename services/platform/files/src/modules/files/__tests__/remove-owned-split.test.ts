import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { careFiles } from "../services/bucket";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { REMOVING_STATUS, STORAGE_ATTEMPTS } from "../services/storage-retry";

/*
 * removeOwnedFiles with no storage call inside an open transaction (F34, ACA-1700): the rows are
 * marked `removing` and committed before the bucket is called, the bucket deletes are retried,
 * and the rows go in a second transaction. A strict purpose whose delete still fails keeps its
 * rows `removing` (never signed or attached again) and the retry finishes.
 */

const as = (a: AuthData) => ({ authData: a });
let uploader: AuthData;
let owner: AuthData;

async function attached(purpose: string, ownerId: string, variants: string[] = ["256"]) {
  const r = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "me.png", mime: "image/png", sizeBytes: 4 },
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

const statusOf = async (id: string) =>
  (await files.fileInfo({ fileIds: [id] }, as(owner))).files[0]?.status ?? null;

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "split group",
    slug: testSlug("split"),
    name: "split academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  uploader = authAs({ tenantID: t.tenantId, grants: [grant("front_desk", t.rootPath)] });
  owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("removeOwnedFiles keeps storage out of transactions (ACA-1700)", () => {
  it("the rows are already committed as removing when the bucket is called", async () => {
    const ownerId = newPublicId("staff");
    const id = await attached("profile_photo", ownerId);
    const seen: (string | null)[] = [];
    const remove = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (key: string) => {
      // A read on another connection sees the committed mark: no transaction is open here.
      seen.push(await statusOf(id));
      return remove(key);
    });
    expect(await files.removeOwnedFiles({ ownerId, purpose: "profile_photo" }, as(owner))).toEqual({
      removed: 1,
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([REMOVING_STATUS]));
    expect(await statusOf(id)).toBeNull();
  });

  it("a passing blip is retried and the removal finishes", async () => {
    const ownerId = newPublicId("staff");
    const id = await attached("staff_official_photo", ownerId);
    const remove = careFiles.remove.bind(careFiles);
    let failures = 0;
    vi.spyOn(careFiles, "remove").mockImplementation(async (key: string) => {
      if (key.endsWith("/v/256") && failures < STORAGE_ATTEMPTS - 1) {
        failures++;
        throw new Error("bucket blip");
      }
      return remove(key);
    });
    expect(
      await files.removeOwnedFiles({ ownerId, purpose: "staff_official_photo" }, as(owner)),
    ).toEqual({ removed: 1 });
    expect(failures).toBe(STORAGE_ATTEMPTS - 1);
    expect(await statusOf(id)).toBeNull();
  });

  it("a strict delete that keeps failing leaves the row removing: never signed or attached", async () => {
    const ownerId = newPublicId("pickupAuthorisation");
    const id = await attached("pickup_photo", ownerId);
    vi.spyOn(careFiles, "remove").mockRejectedValue(new Error("bucket unavailable"));
    await expect(
      files.removeOwnedFiles({ ownerId, purpose: "pickup_photo" }, as(owner)),
    ).rejects.toBeTruthy();
    expect(await statusOf(id)).toBe(REMOVING_STATUS);
    await expect(files.downloadUrl({ fileId: id }, as(uploader))).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      files.attachFiles({ fileIds: [id], ownerId, readers: [] }, as(uploader)),
    ).rejects.toMatchObject({ code: "not_found" });
    vi.restoreAllMocks();
    expect(await files.removeOwnedFiles({ ownerId, purpose: "pickup_photo" }, as(owner))).toEqual({
      removed: 1,
    });
    expect(await statusOf(id)).toBeNull();
  });
});
