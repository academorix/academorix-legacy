import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import { opsWorld } from "../../academy/scheduling/test-world";
import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { careFiles, variantKey } from "./bucket";
import { SITE_IMAGE_VARIANTS } from "./derive";
import { onTenantErasure } from "./erasure";
import { getOrm } from "./orm";

/*
 * files' tenant-erasure handler: `due` removes the academy's objects (a missing key is ignored),
 * including AWS Batch video job outputs that have no row, and hard-deletes the academy's rows (and
 * only them); `requested` / `cancelled` change
 * nothing; a redelivery is a no-op.
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

const seed = (tenantId: string) => {
  const uuid = fromPublicId("tenant", tenantId);
  const fileId = fromPublicId("file", newPublicId("file"));
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO files (id, tenant_id, purpose, name, mime, size_bytes, object_key, status, uploaded_by, created_at)
       VALUES (?::uuid, ?::uuid, 'document', 'scan.pdf', 'application/pdf', 10, ?, 'clean', ?::uuid, now())
       ON CONFLICT DO NOTHING`,
      [fileId, uuid, `${uuid}/${fileId}`, fromPublicId("user", newPublicId("user"))],
    );
    await em.execute(
      `INSERT INTO scan_queue (object_key, tenant_id, file_id, queued_at)
       VALUES (?, ?::uuid, ?::uuid, now()) ON CONFLICT DO NOTHING`,
      [`${uuid}/${fileId}`, uuid, fileId],
    );
  });
};

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM files`);
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

/** A website picture with its original and all five widths in the private bucket (Y11). */
const seedSitePicture = async (tenantId: string) => {
  const uuid = fromPublicId("tenant", tenantId);
  const fileId = fromPublicId("file", newPublicId("file"));
  const key = `${uuid}/${fileId}`;
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO files (id, tenant_id, purpose, name, mime, size_bytes, object_key, status, uploaded_by, created_at)
       VALUES (?::uuid, ?::uuid, 'site_image', 'team.jpg', 'image/jpeg', 10, ?, 'clean', ?::uuid, now())`,
      [fileId, uuid, key, fromPublicId("user", newPublicId("user"))],
    ),
  );
  const keys = [key, ...SITE_IMAGE_VARIANTS.map((w) => variantKey(key, w))];
  for (const k of keys) await careFiles.upload(k, Buffer.from("x"));
  return keys;
};

describe("strict removal of a website picture (SI2, Y11)", () => {
  it("deletes every width, also the ones the row never recorded", async () => {
    const w = await opsWorld("fsr");
    const uuid = fromPublicId("tenant", w.tenantId);
    const publicId = newPublicId("file");
    const fileId = fromPublicId("file", publicId);
    const key = `${uuid}/${fileId}`;
    const ownerId = "site";
    // A derive that crashed after two uploads: the row lists none (or two) widths, the bucket
    // holds all five.
    await withTenant(orm, w.owner, (em) =>
      em.execute(
        `INSERT INTO files (id, tenant_id, purpose, name, mime, size_bytes, object_key, status, uploaded_by, owner_id, variants, created_at)
         VALUES (?::uuid, ?::uuid, 'site_image', 'team.jpg', 'image/jpeg', 10, ?, 'clean', ?::uuid, ?, ARRAY['192','480'], now())`,
        [fileId, uuid, key, fromPublicId("user", newPublicId("user")), ownerId],
      ),
    );
    const keys = [key, ...SITE_IMAGE_VARIANTS.map((v) => variantKey(key, v))];
    for (const k of keys) await careFiles.upload(k, Buffer.from("x"));
    expect(
      await files.removeOwnedFiles(
        { ownerId, purpose: "site_image", fileIds: [publicId] },
        { authData: w.owner },
      ),
    ).toEqual({ removed: 1 });
    for (const k of keys) expect([k, await careFiles.exists(k)]).toEqual([k, false]);
  });
});

describe("files tenant erasure", () => {
  it("a website picture goes with every width, not only the standard two (Y11)", async () => {
    // Two academies of their own, so the other tests' counts stay as they are.
    const C = newPublicId("tenant");
    const D = newPublicId("tenant");
    const mine = await seedSitePicture(C);
    const theirs = await seedSitePicture(D);
    for (const k of [...mine, ...theirs]) expect(await careFiles.exists(k)).toBe(true);
    await onTenantErasure(msg(C, "due"));
    for (const k of mine) expect([k, await careFiles.exists(k)]).toEqual([k, false]);
    for (const k of theirs) expect([k, await careFiles.exists(k)]).toEqual([k, true]);
    for (const k of theirs) await careFiles.remove(k);
  });

  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toBe(1);
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    // Video job outputs (no files row): a result and a stray object under each academy's prefix.
    const jobKey = (t: string, name: string) =>
      `${fromPublicId("tenant", t)}/video-jobs/${fromPublicId("videoJob", newPublicId("videoJob"))}/${name}`;
    const aKeys = [jobKey(A, "result.json"), jobKey(A, "clip-01.mp4")];
    const bKey = jobKey(B, "result.json");
    for (const k of [...aKeys, bKey]) await careFiles.upload(k, Buffer.from("{}"));
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    for (const k of aKeys) expect([k, await careFiles.exists(k)]).toEqual([k, false]);
    expect(await careFiles.exists(bKey)).toBe(true);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    expect(await count(B)).toBe(1);
    await careFiles.remove(bKey);
  });
});
