import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files } from "~encore/clients";

import { idem } from "../../../../platform/service-kit/testing";
import { careFiles } from "../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../platform/files/src/modules/files/actions/scan.action";
import { ERASED_NAME, onAccountErased } from "../modules/read_model/actions/member-erasure.action";
import { getOrm } from "../database/orm";
import { careWorld, type CareWorld } from "./test-world";

/*
 * Backlog 0.17, end to end with the real files service: the erased guardian's own pickup photo.
 * A failed object deletion in the bucket throws out of the erasure (pickup_photo is a strict
 * removal purpose), so the academy's change rolls back: the row keeps its photo reference and
 * the file stays. The redelivery removes the object, the file row and the reference.
 */

let w: CareWorld;
let rowId: string;
let photo: string;
let key: string;

const sql = async <T>(q: string, p: unknown[]) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.execute<T[]>(q, p));
const row = async () =>
  (
    await sql<{ name: string; photo_ref: string | null }>(
      `SELECT name, photo_ref FROM pickup_authorisations WHERE id = ?::uuid`,
      [fromPublicId("pickupAuthorisation", rowId)],
    )
  )[0]!;

beforeAll(async () => {
  w = await careWorld("pperase");
  const g = { authData: w.guardian };
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "pickup_photo",
      name: "me.png",
      mime: "image/png",
      sizeBytes: 5,
    },
    g,
  );
  photo = up.file.id;
  key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", photo)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: photo }, g);
  await onFileUploaded({
    version: 1,
    dedupeKey: photo,
    tenantId: w.tenantId,
    fileId: photo,
    purpose: "pickup_photo",
    ownerId: null,
    mime: "image/png",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  // The guardian's own row on Adam's pickup list (made by the guardian link) carries the photo.
  const [r] = await sql<{ id: string }>(
    `SELECT id::text AS id FROM pickup_authorisations
      WHERE guardian_user_id = ?::uuid AND is_guardian`,
    [fromPublicId("user", w.guardian.userID)],
  );
  rowId = toPublicId("pickupAuthorisation", r!.id);
  await files.attachFiles({ fileIds: [photo], ownerId: rowId, readers: [] }, g);
  await sql(`UPDATE pickup_authorisations SET photo_ref = ? WHERE id = ?::uuid`, [
    photo,
    fromPublicId("pickupAuthorisation", rowId),
  ]);
});

describe("safety: account erased, a failed pickup photo deletion", () => {
  it("throws and rolls the academy's change back; the redelivery removes the photo", async () => {
    const remove = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      if (k === key) throw new Error("bucket unavailable");
      return remove(k);
    });
    await expect(onAccountErased({ version: 1, userId: w.guardian.userID })).rejects.toBeTruthy();
    expect(await row()).toMatchObject({ photo_ref: photo });
    expect((await files.fileInfo({ fileIds: [photo] }, { authData: w.owner })).files).toHaveLength(
      1,
    );
    expect(await careFiles.exists(key)).toBe(true);

    vi.restoreAllMocks();
    expect((await onAccountErased({ version: 1, userId: w.guardian.userID })).rows).toBeGreaterThan(
      0,
    );
    expect(await row()).toEqual({ name: ERASED_NAME, photo_ref: null });
    expect((await files.fileInfo({ fileIds: [photo] }, { authData: w.owner })).files).toHaveLength(
      0,
    );
    expect(await careFiles.exists(key)).toBe(false);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
