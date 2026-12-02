/**
 * `sourcesBySha` (the notice-hold sweep's hash fallback) against the database (ACA-683).
 *
 * The copies' byte hashes are matched with `byte_sha256 = ANY(?::text[])`. They must go in as ONE
 * Postgres array literal: a JavaScript array is spread by the driver into `?, ?, …` and the query
 * fails, so an academy with a broken copy chain failed the `files-notice-hold-sweep` cron every five
 * minutes. These cases prove several hashes, one hash and no hashes through the real query, under
 * each academy's RLS context. Fake data only.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { sourcesBySha } from "../actions/notice-holds";
import { getOrm } from "../../../database/orm";

const A = newPublicId("tenant");
const B = newPublicId("tenant");
const sha = () => randomBytes(32).toString("hex");

/** Records `byteSha` as a stored staff photo's bytes in `tenant`; returns the photo's file id. */
async function staffPhotoHash(tenant: string, byteSha: string, variant = ""): Promise<string> {
  const fileId = newPublicId("file");
  await withTenant(await getOrm(), { tenantID: tenant }, (em) =>
    em.execute(
      `INSERT INTO staff_photo_hashes (tenant_id, file_id, variant, byte_sha256)
       VALUES (?::uuid, ?::uuid, ?, ?)`,
      [fromPublicId("tenant", tenant), fromPublicId("file", fileId), variant, byteSha],
    ),
  );
  return fileId;
}

const lookUp = async (tenant: string, copies: { id: string; sha256: string | null }[]) =>
  withTenant(await getOrm(), { tenantID: tenant }, (em) => sourcesBySha(em, copies));

describe("the notice-hold hash fallback binds one array literal (ACA-683)", () => {
  it("several copies map to their staff photos by their bytes' hash", async () => {
    const [s1, s2] = [sha(), sha()];
    const p1 = await staffPhotoHash(A, s1, "1024");
    const p2 = await staffPhotoHash(A, s2, "256");
    const copies = [
      { id: "fil_copy_one", sha256: s1 },
      { id: "fil_copy_two", sha256: s2 },
      // A second copy of the same bytes, a hash no staff photo has, and a copy with no hash.
      { id: "fil_copy_three", sha256: s1 },
      { id: "fil_copy_other", sha256: sha() },
      { id: "fil_copy_none", sha256: null },
    ];
    const r = await lookUp(A, copies);
    expect(Object.fromEntries(r)).toEqual({
      fil_copy_one: p1,
      fil_copy_two: p2,
      fil_copy_three: p1,
    });
  });

  it("one copy maps to its staff photo", async () => {
    const s = sha();
    const p = await staffPhotoHash(A, s);
    expect(Object.fromEntries(await lookUp(A, [{ id: "fil_solo", sha256: s }]))).toEqual({
      fil_solo: p,
    });
  });

  it("no copies, or copies with no hash, answer an empty map and do not throw", async () => {
    expect((await lookUp(A, [])).size).toBe(0);
    expect((await lookUp(A, [{ id: "fil_nohash", sha256: null }])).size).toBe(0);
  });

  it("another academy's staff photo never matches", async () => {
    const s = sha();
    await staffPhotoHash(B, s);
    expect((await lookUp(A, [{ id: "fil_cross", sha256: s }])).size).toBe(0);
  });
});
