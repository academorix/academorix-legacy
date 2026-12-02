import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { files } from "~encore/clients";

import { opsWorld } from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import {
  tenantErasureHandled,
  type TenantErasureRequestedV1,
} from "../../../../../tenancy/src/infra/topics";
import { variantKey } from "../services/bucket.service";
import { brandAssets, careFiles } from "../../../infra/buckets";
import { SITE_IMAGE_VARIANTS } from "../../images/listeners/derive.listener";
import { ErasureStorageIncomplete, onTenantErasure } from "../listeners/erasure.listener";
import { FakeS3 } from "../../../__tests__/fake-s3";
import { getOrm } from "../../../database/orm";
import { VIDEO_BUCKET_REGION } from "../../video/services/video-bucket.service";
import {
  S3MultipartVideoStorage,
  setVideoStorageForTests,
  type VideoS3Source,
} from "../../video/services/video-storage.service";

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

const seed = (tenantId: string, purpose = "document") => {
  const uuid = fromPublicId("tenant", tenantId);
  const fileId = fromPublicId("file", newPublicId("file"));
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO files (id, tenant_id, purpose, name, mime, size_bytes, object_key, status, uploaded_by, created_at)
       VALUES (?::uuid, ?::uuid, ?, 'scan.pdf', 'application/pdf', 10, ?, 'clean', ?::uuid, now())
       ON CONFLICT DO NOTHING`,
      [fileId, uuid, purpose, `${uuid}/${fileId}`, fromPublicId("user", newPublicId("user"))],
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

const queued = (tenantId: string) =>
  withGlobal(orm, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM scan_queue WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return r!.n;
  });

/** The seeded file's object key (seed() keys it `<tenant uuid>/<file uuid>`). */
const rowKey = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ object_key: string }[]>(`SELECT object_key FROM files`);
    return r!.object_key;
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

  /*
   * C-12 step 1: nothing is swallowed. A bucket failure stops the pass before the rows go and
   * before the receipt, so the academy stays erasing and the redelivery still has every key.
   */
  describe("a bucket failure", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("throws before any row goes and before the receipt; a redelivery finishes", async () => {
      const T = newPublicId("tenant");
      await seed(T);
      const key = await rowKey(T);
      const orphan = `${fromPublicId("tenant", T)}/orphan-no-row`;
      await careFiles.upload(key, Buffer.from("x"));
      await careFiles.upload(orphan, Buffer.from("x"));
      const real = careFiles.remove.bind(careFiles);
      const remove = vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
        if (k === key) throw new Error("bucket unavailable sentinel-bucket-0a1b2c-never-printed");
        return real(k);
      });
      const publish = vi.spyOn(tenantErasureHandled, "publish");
      const err = await onTenantErasure(msg(T, "due")).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(err).toBeInstanceOf(Error);
      // The error names counts and the error class only: no key, no message of the bucket.
      expect(err!.message).not.toContain("sentinel-");
      expect(err!.message).not.toContain(key);
      expect(publish).not.toHaveBeenCalled();
      expect(await count(T)).toBe(1);
      expect(await queued(T)).toBe(1);
      // The bucket recovers: the redelivery completes and reports once.
      remove.mockRestore();
      await onTenantErasure(msg(T, "due"));
      expect(await count(T)).toBe(0);
      expect(await queued(T)).toBe(0);
      expect(publish).toHaveBeenCalledTimes(1);
      expect(await careFiles.exists(key)).toBe(false);
      expect(await careFiles.exists(orphan)).toBe(false);
    });

    it("an object already gone is done; only a real error stops the pass", async () => {
      const T = newPublicId("tenant");
      await seed(T);
      const real = careFiles.remove.bind(careFiles);
      vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
        await real(k).catch(() => undefined);
        throw Object.assign(new Error("no such object"), { name: "ObjectNotFound" });
      });
      await onTenantErasure(msg(T, "due"));
      expect(await count(T)).toBe(0);
    });

    it("a failed listing throws too (the final check cannot pass unproven)", async () => {
      const T = newPublicId("tenant");
      await seed(T);
      const publish = vi.spyOn(tenantErasureHandled, "publish");
      vi.spyOn(careFiles, "list").mockImplementation(() => {
        throw new Error("listing unavailable");
      });
      await expect(onTenantErasure(msg(T, "due"))).rejects.toBeInstanceOf(Error);
      expect(publish).not.toHaveBeenCalled();
      expect(await count(T)).toBe(1);
      vi.restoreAllMocks();
      await onTenantErasure(msg(T, "due"));
      expect(await count(T)).toBe(0);
    });
  });

  it("removes an object that has no row, and never touches another academy's keys", async () => {
    const T = newPublicId("tenant");
    const tUuid = fromPublicId("tenant", T);
    // Another academy whose uuid shares every character but the last, and a key that starts with
    // this academy's uuid but is not under `<uuid>/`.
    const lastChar = tUuid.endsWith("0") ? "1" : "0";
    const other = toPublicId("tenant", `${tUuid.slice(0, -1)}${lastChar}`);
    await seed(T);
    await seed(other);
    const mine = [`${tUuid}/orphan-a`, `${tUuid}/video-jobs/j/result.json`, `${tUuid}/x/y/z`];
    const theirs = [
      `${fromPublicId("tenant", other)}/orphan-a`,
      `${fromPublicId("tenant", other)}/${await rowKey(other).then((k) => k.split("/")[1])}`,
      `${tUuid}2/orphan-a`,
      `${tUuid}-orphan`,
    ];
    for (const k of [...mine, ...theirs]) await careFiles.upload(k, Buffer.from("x"));
    await brandAssets.upload(`${tUuid}/logo-orphan`, Buffer.from("x"));
    await onTenantErasure(msg(T, "due"));
    for (const k of mine) expect([k, await careFiles.exists(k)]).toEqual([k, false]);
    expect(await brandAssets.exists(`${tUuid}/logo-orphan`)).toBe(false);
    for (const k of theirs) expect([k, await careFiles.exists(k)]).toEqual([k, true]);
    expect(await count(other)).toBe(1);
    for (const k of theirs) await careFiles.remove(k);
  });

  it("leaves the retained certificate of erasure in place (ACA-854)", async () => {
    const T = newPublicId("tenant");
    const tUuid = fromPublicId("tenant", T);
    await seed(T);
    const cert = `${tUuid}/erasure-certificate/${fromPublicId("file", newPublicId("file"))}.pdf`;
    const orphan = `${tUuid}/orphan-b`;
    await careFiles.upload(cert, Buffer.from("%PDF"));
    await careFiles.upload(orphan, Buffer.from("x"));
    // A redelivered `due` after the certificate was made: the sweep keeps it and still finishes.
    await onTenantErasure(msg(T, "due"));
    await onTenantErasure(msg(T, "due"));
    expect(await count(T)).toBe(0);
    expect(await careFiles.exists(orphan)).toBe(false);
    expect(await careFiles.exists(cert)).toBe(true);
    await careFiles.remove(cert);
  });

  it("tries the public brand bucket for logo rows only, by row key", async () => {
    const T = newPublicId("tenant");
    await seed(T);
    await seed(T, "brand_logo");
    const remove = vi.spyOn(brandAssets, "remove");
    await onTenantErasure(msg(T, "due"));
    const keys = remove.mock.calls.map((c) => c[0]);
    // Only the logo's key and its variants (2 + 1), never the document's.
    expect(keys).toHaveLength(3);
    expect(new Set(keys.map((k) => k.split("/v/")[0])).size).toBe(1);
    vi.restoreAllMocks();
  });
  it("deletes this academy's object_cleanup entries only, after the objects are gone", async () => {
    const T = newPublicId("tenant");
    const other = newPublicId("tenant");
    await seed(T);
    const entry = (t: string, key: string) =>
      withGlobal(orm, (em) =>
        em.execute(
          `INSERT INTO object_cleanup (bucket, object_key, tenant_id, reason)
           VALUES ('care-files', ?, ?::uuid, 'removed_owned')`,
          [key, fromPublicId("tenant", t)],
        ),
      );
    const left = (t: string) =>
      withGlobal(orm, async (em) => {
        const [r] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM object_cleanup WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", t)],
        );
        return r!.n;
      });
    await entry(T, `${fromPublicId("tenant", T)}/stuck-a`);
    await entry(other, `${fromPublicId("tenant", other)}/stuck-a`);
    // A failing bucket: the pass throws before any table is touched, the entry stays.
    vi.spyOn(careFiles, "remove").mockRejectedValue(new Error("bucket unavailable"));
    await expect(onTenantErasure(msg(T, "due"))).rejects.toBeInstanceOf(Error);
    expect(await left(T)).toBe(1);
    vi.restoreAllMocks();
    await onTenantErasure(msg(T, "due"));
    expect(await left(T)).toBe(0);
    expect(await left(other)).toBe(1);
    await withGlobal(orm, (em) =>
      em.execute(`DELETE FROM object_cleanup WHERE tenant_id = ?::uuid`, [
        fromPublicId("tenant", other),
      ]),
    );
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const statuses = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) =>
    (await em.execute<{ status: string }[]>(`SELECT status FROM files`)).map((r) => r.status),
  );

describe("files tenant erasure keeps storage out of transactions (ACA-1700)", () => {
  it("a delete that keeps failing keeps the rows (removing) and the redelivery finishes", async () => {
    const C = newPublicId("tenant");
    await seed(C);
    const uuid = fromPublicId("tenant", C);
    const remove = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (key: string) => {
      if (key.startsWith(uuid)) throw new Error("bucket unavailable");
      return remove(key);
    });
    await expect(onTenantErasure(msg(C, "due"))).rejects.toBeInstanceOf(ErasureStorageIncomplete);
    // No row dropped while its object may still be in the bucket; none is served meanwhile.
    expect(await statuses(C)).toEqual(["removing"]);
    vi.restoreAllMocks();
    await onTenantErasure(msg(C, "due"));
    expect(await count(C)).toBe(0);
  });

  it("the rows are committed as removing before the bucket is called", async () => {
    const D = newPublicId("tenant");
    await seed(D);
    const uuid = fromPublicId("tenant", D);
    const seen: string[][] = [];
    const remove = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (key: string) => {
      if (key.startsWith(uuid)) seen.push(await statuses(D));
      return remove(key);
    });
    await onTenantErasure(msg(D, "due"));
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) expect(s).toEqual(["removing"]);
    expect(await count(D)).toBe(0);
  });
});

/*
 * The real video bucket is proven empty before the receipt (ACA-1646, ACA-854): the certificate of
 * erasure lists the services' receipts, so files must not report while a video object of the
 * academy is still in the video bucket. The bucket is an in-memory S3 (fake-s3.ts), made-up keys.
 */
describe("files tenant erasure proves the video bucket empty before the receipt", () => {
  const TARGET = {
    bucket: "academorix-video-erasure-test",
    region: VIDEO_BUCKET_REGION,
    accessKeyId: "fake-erasure-test-key-id",
    secretAccessKey: "fake-erasure-test-not-a-secret",
  };
  const sourceOver = (s3: FakeS3) => async (): Promise<VideoS3Source> => ({
    privacySigned: true,
    target: TARGET,
    fetch: s3.fetch,
    now: () => new Date(s3.clock),
  });
  const videoKey = (tenantId: string, area: "video" | "skills" = "video") =>
    `${fromPublicId("tenant", tenantId)}/${area}/${fromPublicId("file", newPublicId("file"))}`;

  afterEach(() => {
    setVideoStorageForTests(null);
    vi.restoreAllMocks();
  });

  it("a video object left after the removal throws, writes no receipt, and the redelivery completes", async () => {
    const T = newPublicId("tenant");
    await seed(T);
    const s3 = new FakeS3(TARGET);
    const video = videoKey(T);
    const late = videoKey(T, "skills");
    const theirs = videoKey(newPublicId("tenant"));
    for (const k of [video, theirs]) s3.objects.set(k, { size: 1, etag: "x" });
    // An upload that completes while the erasure runs: it lands after the prefix removal.
    let landLate = true;
    class LateUpload extends S3MultipartVideoStorage {
      override async removeTenantObjects(tenantUuid: string) {
        const n = await super.removeTenantObjects(tenantUuid);
        if (landLate) s3.objects.set(late, { size: 1, etag: "x" });
        landLate = false;
        return n;
      }
    }
    setVideoStorageForTests(new LateUpload(sourceOver(s3)));
    const publish = vi.spyOn(tenantErasureHandled, "publish");
    const err = await onTenantErasure(msg(T, "due")).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ErasureStorageIncomplete);
    expect((err as ErasureStorageIncomplete).left).toBe(1);
    expect((err as ErasureStorageIncomplete).failed).toBe(0);
    // Counts only: no key of the academy in the message.
    expect((err as Error).message).not.toContain(fromPublicId("tenant", T));
    expect(publish).not.toHaveBeenCalled();
    expect(await statuses(T)).toEqual(["removing"]);
    expect(await queued(T)).toBe(1);
    expect(s3.objects.has(video)).toBe(false);
    expect(s3.objects.has(late)).toBe(true);
    // The redelivery removes it, proves the bucket empty and reports once.
    await onTenantErasure(msg(T, "due"));
    expect(publish).toHaveBeenCalledTimes(1);
    expect(await count(T)).toBe(0);
    expect(s3.objects.has(late)).toBe(false);
    expect(s3.objects.has(theirs)).toBe(true);
  });

  it("an in-flight upload left, or a video count that fails, also holds the receipt", async () => {
    const T = newPublicId("tenant");
    await seed(T);
    const s3 = new FakeS3(TARGET);
    // A multipart upload started while the erasure runs: in flight after the prefix removal.
    let startLate = true;
    class LateStart extends S3MultipartVideoStorage {
      override async removeTenantObjects(tenantUuid: string) {
        const n = await super.removeTenantObjects(tenantUuid);
        if (startLate)
          await this.createUpload({ objectKey: videoKey(T), mime: "video/mp4", sizeBytes: 10 });
        startLate = false;
        return n;
      }
    }
    setVideoStorageForTests(new LateStart(sourceOver(s3)));
    const publish = vi.spyOn(tenantErasureHandled, "publish");
    const first = await onTenantErasure(msg(T, "due")).then(
      () => null,
      (e: unknown) => e,
    );
    expect(first).toBeInstanceOf(ErasureStorageIncomplete);
    expect((first as ErasureStorageIncomplete).left).toBe(1);
    expect(s3.uploads.size).toBe(1);
    // The video bucket's listing fails: nothing is proven, so the pass fails as well.
    class Unlisted extends S3MultipartVideoStorage {
      override async countTenantObjects(): Promise<number> {
        throw new Error("video listing unavailable sentinel-video-list-0c1d-never-printed");
      }
    }
    setVideoStorageForTests(new Unlisted(sourceOver(s3)));
    const second = await onTenantErasure(msg(T, "due")).then(
      () => null,
      (e: unknown) => e,
    );
    expect(second).toBeInstanceOf(ErasureStorageIncomplete);
    expect((second as ErasureStorageIncomplete).failed).toBe(1);
    expect((second as Error).message).not.toContain("sentinel-");
    expect(publish).not.toHaveBeenCalled();
    expect(await count(T)).toBe(1);
    // The upload was aborted by that pass's removal; the next redelivery proves it and reports.
    expect(s3.uploads.size).toBe(0);
    setVideoStorageForTests(new S3MultipartVideoStorage(sourceOver(s3)));
    await onTenantErasure(msg(T, "due"));
    expect(publish).toHaveBeenCalledTimes(1);
    expect(await count(T)).toBe(0);
  });
});
