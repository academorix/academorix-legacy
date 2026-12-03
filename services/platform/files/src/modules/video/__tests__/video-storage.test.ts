// Academorix file contract:
// Purpose: proves the real video storages refuse everything while the privacy switch is off and behave once open: the S3 one (parts, resume, complete, remove, erase) against the fake S3, the Doha GCS one (one resumable session, complete, signed read, remove, erase, deletion sweep) against the fake GCS through the files endpoints.
// Boundary: no real bucket, no real key; the S3 environment is injected.
// Runtime: vitest (encore test)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import type { TenantErasureRequestedV1 } from "../../../../../tenancy/src/infra/topics";
import { careFiles } from "../../../infra/buckets";
import { onTenantErasure } from "../../files/listeners/erasure.listener";
import { FileRow } from "../../../database/entities/entities";
import { FakeGcs, fakeGcsIdentity } from "../../../__tests__/fake-gcs";
import { FakeS3 } from "../../../__tests__/fake-s3";
import {
  GCS_CHUNK_BYTES,
  GCS_SESSION_TTL_S,
  VIDEO_GCS_LOCATION,
  type GcsVideoSource,
} from "../../files/functions/gcs-video.function";
import { getOrm } from "../../../database/orm";
import {
  gcsVideoBucketFor,
  VIDEO_GCS_BUCKET_BY_ENV_NAME,
  videoBucketFor,
  videoTarget,
} from "../services/video-bucket.service";
import {
  gcsVideoStorage,
  isVideoStorageRefusal,
  LocalFakeVideoStorage,
  MATCH_VIDEO_PURPOSE,
  S3MultipartVideoStorage,
  s3PartSizeFor,
  setVideoStorageForTests,
  VIDEO_STORAGE_NOT_CONFIGURED,
  videoDeletionStorage,
  videoStorage,
  withRealBucketDeletion,
  type VideoS3Source,
} from "../services/video-storage.service";

/*
 * The real video bucket behind `S3MultipartVideoStorage`, built and tested with the privacy switch
 * OFF (apps/academorix/docs/src/internal/runbooks/video-storage.md). Everything runs against an in-memory S3 (fake-s3.ts) with a
 * made-up bucket and made-up keys: no AWS call, no real key. What this file proves:
 *
 *  - the seam REFUSES every method until the video privacy assessment is signed, the environment
 *    has its bucket and both secrets exist (and never falls back to the fake);
 *  - with everything injected: 3 GB = 48 parts of 64 MiB, presigned links without the secret key,
 *    resume gives only the missing parts, completing is refused while a part is missing or the
 *    wrong size, the join body is right, remove aborts, tenant erasure sweeps the prefixes.
 */

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const BUCKET = "academorix-video-test-bucket";
/** The region the made-up targets below use (any region: the fake S3 checks only that it signs for it). */
const VIDEO_BUCKET_REGION = "eu-south-1";
const KEY_ID = "AKIAFAKEVIDEOTEST000";
const KEY_SECRET = "sentinel-video-secret-0f1e2d3c-never-printed";
const TARGET = {
  bucket: BUCKET,
  region: VIDEO_BUCKET_REGION,
  accessKeyId: KEY_ID,
  secretAccessKey: KEY_SECRET,
};
const HOST = `${BUCKET}.s3.${VIDEO_BUCKET_REGION}.amazonaws.com`;

const newFake = () =>
  new FakeS3({
    bucket: BUCKET,
    region: VIDEO_BUCKET_REGION,
    accessKeyId: KEY_ID,
    secretAccessKey: KEY_SECRET,
  });

/** The real class with a source that can say anything; defaults are "everything on". */
const storageOver = (fake: FakeS3, over: Partial<VideoS3Source> = {}) =>
  new S3MultipartVideoStorage(async () => ({
    privacySigned: true,
    target: TARGET,
    fetch: fake.fetch,
    now: () => new Date(fake.clock),
    ...over,
  }));

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** The refusal's stable code and message, or "ok". */
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return isVideoStorageRefusal(e) ? `${err.code}: ${err.message}` : `other ${String(e)}`;
  }
};
const REFUSED = `failed_precondition: ${VIDEO_STORAGE_NOT_CONFIGURED}`;

/** The value, or the test fails here (no non-null assertion). */
function must<T>(v: T | null | undefined, what = "a value"): T {
  if (v === null || v === undefined) throw new Error(`test: expected ${what}`);
  return v;
}

const tenantUuid = () => fromPublicId("tenant", newPublicId("tenant"));
const keyFor = (tenant: string, area: "video" | "skills" = "video") =>
  `${tenant}/${area}/${fromPublicId("file", newPublicId("file"))}`;

/** The calls that need the privacy switch (started one at a time, so no rejection is left waiting). */
const gatedCalls = (s: S3MultipartVideoStorage): (() => Promise<unknown>)[] => [
  () => s.createUpload({ objectKey: keyFor(tenantUuid()), mime: "video/mp4", sizeBytes: 100 }),
  () => s.completedSize(keyFor(tenantUuid()), 100, 64 * MIB),
  () => s.stageLocal(keyFor(tenantUuid()), 100, 64 * MIB, "mp4"),
  () => s.readUrls(keyFor(tenantUuid()), 100, 64 * MIB, 3600),
];
/** Deletion: needs the bucket and keys only, never the privacy switch. */
const deletionCalls = (s: S3MultipartVideoStorage): (() => Promise<unknown>)[] => [
  () => s.remove(keyFor(tenantUuid()), 100, 64 * MIB),
  () => s.removeTenantObjects(tenantUuid()),
];
/** Every call of the seam. */
const allCalls = (s: S3MultipartVideoStorage) => [...gatedCalls(s), ...deletionCalls(s)];

describe("the real video bucket refuses until it may run", () => {
  it("privacy assessment not signed (the default): create, complete, read and stage refuse, with bucket and keys present, and never call S3", async () => {
    const fake = newFake();
    const s = storageOver(fake, { privacySigned: false });
    for (const call of gatedCalls(s)) expect(await refusal(call())).toBe(REFUSED);
    expect(fake.calls).toEqual([]);
    expect(s.name).toBe("s3");
    // The pure part-size rule is not a storage call and answers.
    expect(s.partSizeFor(100)).toBe(64 * MIB);
  });

  it("deletion still works with the privacy switch off, so closing it never traps video", async () => {
    const fake = newFake();
    const open = storageOver(fake);
    const key = keyFor(tenantUuid());
    const up = await open.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 10 });
    await fake.putPart(up.parts[0]!.url, 10);
    expect(fake.uploads.size).toBe(1);
    const closed = storageOver(fake, { privacySigned: false });
    await closed.remove(key, 10, up.partSize);
    expect(fake.uploads.size).toBe(0);
    // Tenant erasure reaches a finished object too.
    const tenant = tenantUuid();
    const done = keyFor(tenant);
    const d = await open.createUpload({ objectKey: done, mime: "video/mp4", sizeBytes: 10 });
    await fake.putPart(d.parts[0]!.url, 10);
    await open.completedSize(done, 10, d.partSize);
    expect(fake.objects.has(done)).toBe(true);
    expect(await closed.removeTenantObjects(tenant)).toBeGreaterThan(0);
    expect(fake.objects.has(done)).toBe(false);
    // Without a bucket and keys deletion refuses like everything else.
    for (const call of deletionCalls(storageOver(fake, { target: null })))
      expect(await refusal(call())).toBe(REFUSED);
  });

  it("assessment signed but no bucket for the environment, or a missing key: every method refuses", async () => {
    const fake = newFake();
    for (const target of [
      videoTarget("no-such-env", { buckets: {}, accessKeyId: KEY_ID, secretAccessKey: KEY_SECRET }),
      videoTarget("e2e", {
        buckets: { e2e: BUCKET },
        accessKeyId: "",
        secretAccessKey: KEY_SECRET,
      }),
      videoTarget("e2e", { buckets: { e2e: BUCKET }, accessKeyId: KEY_ID, secretAccessKey: "" }),
      null,
    ]) {
      expect(target).toBeNull();
      const s = storageOver(fake, { target });
      for (const call of allCalls(s)) expect(await refusal(call())).toBe(REFUSED);
    }
    expect(fake.calls).toEqual([]);
  });

  it("a source that fails is a refusal, not a leak", async () => {
    const s = new S3MultipartVideoStorage(async () => {
      throw new Error("flag store down");
    });
    for (const call of allCalls(s)) expect(await refusal(call())).toBe(REFUSED);
  });

  it("the production source refuses in tests: privacy flag off by default, no bucket in the environment map, secrets read as unset", async () => {
    const s = new S3MultipartVideoStorage();
    for (const call of allCalls(s)) expect(await refusal(call())).toBe(REFUSED);
    expect(videoBucketFor("staging-aws", {})).toBeNull();
  });

  it("the bucket is the environment's own, in its active region (ACA-3982)", () => {
    const t = videoTarget("e2e", {
      buckets: { e2e: BUCKET },
      accessKeyId: KEY_ID,
      secretAccessKey: KEY_SECRET,
      env: {},
    });
    // e2e is not self-hosted: its region is its data region's (the registry), never a literal here
    expect(t).toEqual({ ...TARGET, region: "me-central-1" });
    // a self-host with no known host region has no target at all
    expect(
      videoTarget("production-selfhost", {
        buckets: { "production-selfhost": BUCKET },
        accessKeyId: KEY_ID,
        secretAccessKey: KEY_SECRET,
        env: { ACADEMORIX_SELFHOST: "1" },
      }),
    ).toBeNull();
    // Exact names only: a prefix of a real name is not that environment.
    expect(videoBucketFor("e2e-x", { e2e: BUCKET })).toBeNull();
    expect(videoBucketFor("toString", { e2e: BUCKET })).toBeNull();
  });

  it("with no override the storage in use is the local fake (provider flag 'fake')", async () => {
    setVideoStorageForTests(null);
    const s = await videoStorage();
    expect(s.name).toBe("fake");
    expect(s).toBeInstanceOf(LocalFakeVideoStorage);
    expect(s.partSizeFor(1)).toBe(8 * MIB);
  });

  it("the deletion storage works with no override too: the fake as the primary, the unmapped real bucket skipped", async () => {
    setVideoStorageForTests(null);
    const s = await videoDeletionStorage();
    expect(s.name).toBe("fake");
    const key = keyFor(tenantUuid());
    await expect(s.remove(key, 10, 8 * MIB)).resolves.toBeUndefined();
    expect(await s.removeTenantObjects(tenantUuid())).toBe(0);
    // The flag's unreadable branch (a failing read) needs an injected config client: testbed only.
  });
});

describe("part sizes", () => {
  it("are at least 64 MiB, whole MiB, and never need over 9000 parts", () => {
    expect(s3PartSizeFor(1)).toBe(64 * MIB);
    expect(s3PartSizeFor(3 * GIB)).toBe(64 * MIB);
    expect(s3PartSizeFor(8 * GIB)).toBe(64 * MIB);
    const huge = 1_000_000_000_000;
    const p = s3PartSizeFor(huge);
    expect(p % MIB).toBe(0);
    expect(Math.ceil(huge / p)).toBeLessThanOrEqual(9000);
  });
});

describe("the real bucket's seam over an in-memory S3", () => {
  const SIZE = 3 * GIB - 1000;

  it("3 GB: 48 parts of 64 MiB with a short last part, presigned links, no secret key anywhere", async () => {
    const fake = newFake();
    const s = storageOver(fake);
    const key = keyFor(tenantUuid());
    const up = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: SIZE });
    expect(up.partSize).toBe(64 * MIB);
    expect(up.ttlSeconds).toBe(3600);
    expect(up.parts).toHaveLength(48);
    expect(up.parts.map((p) => p.partNumber)).toEqual(Array.from({ length: 48 }, (_, i) => i + 1));
    expect(up.parts.slice(0, 47).every((p) => p.sizeBytes === 64 * MIB)).toBe(true);
    expect(up.parts[47]!.sizeBytes).toBe(64 * MIB - 1000);
    expect(up.parts.reduce((n, p) => n + p.sizeBytes, 0)).toBe(SIZE);
    for (const p of up.parts) {
      expect(p.url.startsWith(`https://${HOST}/${key}?`)).toBe(true);
      expect(p.url).toContain(`partNumber=${p.partNumber}`);
      expect(p.url).toContain(`uploadId=${encodeURIComponent(up.uploadId)}`);
      expect(p.url).toContain("X-Amz-Expires=3600");
      expect(p.url).toMatch(/X-Amz-Signature=[0-9a-f]{64}$/);
      expect(p.url).not.toContain(KEY_SECRET);
    }
    expect(JSON.stringify(up)).not.toContain(KEY_SECRET);
    // The upload is encrypted at rest (SSE-S3) and typed.
    const started = [...fake.uploads.values()];
    expect(started).toHaveLength(1);
    expect(started[0]!.sse).toBe("AES256");
    expect(started[0]!.contentType).toBe("video/mp4");
    // The links work (the fake checks each signature with the real key): the browser PUTs the bytes.
    for (const p of up.parts) expect(await fake.putPart(p.url, p.sizeBytes)).toBe(200);
    // No credential ever travelled in a URL or body.
    expect(JSON.stringify(fake.calls)).not.toContain(KEY_SECRET);
  });

  it("a part link takes only a body of the declared size (Content-Length is signed)", async () => {
    const fake = newFake();
    const s = storageOver(fake);
    const up = await s.createUpload({
      objectKey: keyFor(tenantUuid()),
      mime: "video/mp4",
      sizeBytes: 10,
    });
    const p = up.parts[0]!;
    expect(p.url).toContain("X-Amz-SignedHeaders=content-length%3Bhost");
    expect(await fake.putPart(p.url, p.sizeBytes + 1)).toBe(403);
    expect(await fake.putPart(p.url, p.sizeBytes)).toBe(200);
  });

  it("a link expires after 60 minutes", async () => {
    const fake = newFake();
    const s = storageOver(fake);
    const up = await s.createUpload({
      objectKey: keyFor(tenantUuid()),
      mime: "video/mp4",
      sizeBytes: 10,
    });
    fake.clock += 3601 * 1000;
    expect(await fake.putPart(up.parts[0]!.url, 10)).toBe(403);
  });

  it("is idempotent per object key and resumes with only the missing parts", async () => {
    const fake = newFake();
    fake.pageSize = 5; // ListParts and ListMultipartUploads come in pages
    const s = storageOver(fake);
    const key = keyFor(tenantUuid());
    const other = keyFor(tenantUuid());
    const first = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: SIZE });
    // Another upload in flight (another key) is never taken for this one.
    const second = await s.createUpload({ objectKey: other, mime: "video/mp4", sizeBytes: 10 });
    expect(second.uploadId).not.toBe(first.uploadId);
    const have = new Set([1, 2, 3, 4, 5, 6, 7, 20, 48]);
    for (const p of first.parts.filter((x) => have.has(x.partNumber)))
      expect(await fake.putPart(p.url, p.sizeBytes)).toBe(200);
    // A part of the wrong size is refused at the door (its length is signed): it can't overwrite part 3.
    expect(await fake.putPart(first.parts[2]!.url, 7)).toBe(403);

    fake.clock += 2 * 3600 * 1000; // the first links expired: fresh ones
    const again = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: SIZE });
    expect(again.uploadId).toBe(first.uploadId);
    expect(fake.uploads.size).toBe(2);
    const missing = Array.from({ length: 48 }, (_, i) => i + 1).filter((n) => !have.has(n));
    expect(again.parts.map((p) => p.partNumber)).toEqual(missing);
    for (const p of again.parts) expect(p.url).not.toBe(first.parts[p.partNumber - 1]!.url);
    expect(await fake.putPart(again.parts[0]!.url, again.parts[0]!.sizeBytes)).toBe(200);
  });

  it("completes only when every part is there with the declared size, and says the stored size", async () => {
    const fake = newFake();
    const s = storageOver(fake);
    const key = keyFor(tenantUuid());
    const up = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: SIZE });
    // Nothing uploaded, then all but one: not complete, and nothing is joined.
    expect(await s.completedSize(key, SIZE, up.partSize)).toBeNull();
    for (const p of up.parts.slice(1)) await fake.putPart(p.url, p.sizeBytes);
    expect(await s.completedSize(key, SIZE, up.partSize)).toBeNull();
    // The missing part arrives with the wrong size: still not complete.
    await fake.putPart(up.parts[0]!.url, 64 * MIB - 1);
    expect(await s.completedSize(key, SIZE, up.partSize)).toBeNull();
    expect(fake.completeBodies).toEqual([]);
    expect(fake.objects.size).toBe(0);
    // The right size: joined, and the stored size comes back.
    expect(await fake.putPart(up.parts[0]!.url, 64 * MIB)).toBe(200);
    expect(await s.completedSize(key, SIZE, up.partSize)).toBe(SIZE);
    expect(fake.completeBodies).toHaveLength(1);
    const body = fake.completeBodies[0]!;
    expect(body.startsWith("<CompleteMultipartUpload>")).toBe(true);
    expect(body.endsWith("</CompleteMultipartUpload>")).toBe(true);
    const numbers = [...body.matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map((m) => Number(m[1]));
    expect(numbers).toEqual(Array.from({ length: 48 }, (_, i) => i + 1));
    // Every ETag comes from the server's own listing (the browser never reports one).
    expect([...body.matchAll(/<ETag>&quot;[0-9a-f]{32}&quot;<\/ETag>/g)]).toHaveLength(48);
    expect(fake.objects.get(key)!.size).toBe(SIZE);
    expect(fake.uploads.size).toBe(0);
    // Asked again (a retry after a lost answer): the same size, nothing joined twice.
    expect(await s.completedSize(key, SIZE, up.partSize)).toBe(SIZE);
    expect(fake.completeBodies).toHaveLength(1);
    // A resumed request for a complete object has nothing left to upload.
    const resumed = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: SIZE });
    expect(resumed.parts).toEqual([]);
    expect(fake.uploads.size).toBe(0);
  });

  it("a declared size that doesn't match the parts is not complete", async () => {
    const fake = newFake();
    const s = storageOver(fake);
    const key = keyFor(tenantUuid());
    const up = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 100 });
    await fake.putPart(up.parts[0]!.url, 99);
    expect(await s.completedSize(key, 100, up.partSize)).toBeNull();
  });

  it("reads the stored video with one presigned GET (the GPU worker's link)", async () => {
    const fake = newFake();
    const s = storageOver(fake);
    const key = keyFor(tenantUuid());
    const up = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 50 });
    await fake.putPart(up.parts[0]!.url, 50);
    expect(await s.completedSize(key, 50, up.partSize)).toBe(50);
    const urls = await s.readUrls(key, 50, up.partSize, 3600);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toMatchObject({ partNumber: 1, sizeBytes: 50 });
    expect(urls[0]!.url.startsWith(`https://${HOST}/${key}?`)).toBe(true);
    expect(urls[0]!.url).toContain("X-Amz-Expires=3600");
    expect(urls[0]!.url).not.toContain(KEY_SECRET);
    expect((await fake.fetch(urls[0]!.url)).status).toBe(200);
  });

  it("remove aborts an in-flight upload and deletes the object", async () => {
    const fake = newFake();
    const s = storageOver(fake);
    const inFlight = keyFor(tenantUuid());
    const done = keyFor(tenantUuid());
    await s.createUpload({ objectKey: inFlight, mime: "video/mp4", sizeBytes: 10 });
    const d = await s.createUpload({ objectKey: done, mime: "video/mp4", sizeBytes: 10 });
    await fake.putPart(d.parts[0]!.url, 10);
    await s.completedSize(done, 10, d.partSize);
    expect(fake.objects.has(done)).toBe(true);
    expect(fake.uploads.size).toBe(1);
    await s.remove(inFlight, 10, d.partSize);
    expect(fake.uploads.size).toBe(0);
    await s.remove(done, 10, d.partSize);
    expect(fake.objects.size).toBe(0);
    // Idempotent: nothing left, nothing fails.
    await s.remove(done, 10, d.partSize);
  });

  it("removes one academy's whole video prefixes and in-flight uploads, and nothing else", async () => {
    const fake = newFake();
    fake.pageSize = 2;
    const s = storageOver(fake);
    const t = tenantUuid();
    const other = tenantUuid();
    const mine = [keyFor(t), keyFor(t), keyFor(t, "skills")];
    const keep = [keyFor(other), keyFor(other, "skills"), `${t}/video-jobs/j1/result.json`];
    for (const k of [...mine, ...keep]) fake.objects.set(k, { size: 1, etag: "x" });
    await s.createUpload({ objectKey: keyFor(t), mime: "video/mp4", sizeBytes: 10 });
    await s.createUpload({ objectKey: keyFor(other), mime: "video/mp4", sizeBytes: 10 });
    expect(await s.removeTenantObjects(t)).toBe(mine.length + 1);
    expect([...fake.objects.keys()].sort()).toEqual([...keep].sort());
    expect([...fake.uploads.values()].every((u) => u.key.startsWith(`${other}/`))).toBe(true);
    expect(fake.uploads.size).toBe(1);
    // A malformed academy id never turns into a wider prefix.
    for (const bad of ["", "abc", `${t}/`, "../", "*"])
      expect(await code(s.removeTenantObjects(bad))).not.toBe("ok");
    expect(fake.objects.size).toBe(keep.length);
  });

  it("counts one academy's video prefixes and in-flight uploads exactly as erasure removes them", async () => {
    const fake = newFake();
    fake.pageSize = 2;
    const s = storageOver(fake, { privacySigned: false });
    const t = tenantUuid();
    const other = tenantUuid();
    const mine = [keyFor(t), keyFor(t), keyFor(t, "skills")];
    const keep = [keyFor(other), keyFor(other, "skills"), `${t}/video-jobs/j1/result.json`];
    for (const k of [...mine, ...keep]) fake.objects.set(k, { size: 1, etag: "x" });
    await storageOver(fake).createUpload({
      objectKey: keyFor(t, "skills"),
      mime: "video/mp4",
      sizeBytes: 10,
    });
    // Every page, both prefixes, the in-flight upload; never another academy or another folder.
    expect(await s.countTenantObjects(t)).toBe(mine.length + 1);
    expect(await s.countTenantObjects(other)).toBe(2);
    await s.removeTenantObjects(t);
    expect(await s.countTenantObjects(t)).toBe(0);
    for (const bad of ["", "abc", `${t}/`, "../", "*"])
      expect(await code(s.countTenantObjects(bad))).not.toBe("ok");
    // No bucket: the one refusal; a mapped bucket with unreadable keys: an error (retried).
    expect(await refusal(storageOver(fake, { target: null }).countTenantObjects(t))).toBe(REFUSED);
    await expect(
      storageOver(fake, { target: null, bucketMapped: true }).countTenantObjects(t),
    ).rejects.toThrow(/unreadable/);
  });

  it("never stages a file locally, even when open", async () => {
    const s = storageOver(newFake());
    expect(await code(s.stageLocal(keyFor(tenantUuid()), 10, 64 * MIB, "mp4"))).toBe(
      "failed_precondition",
    );
  });

  it("a request signed with another secret is refused by S3 (the fake checks every signature)", async () => {
    const fake = newFake();
    const s = storageOver(fake, {
      target: { ...TARGET, secretAccessKey: "sentinel-wrong-secret-0a0b-never-printed" },
    });
    await expect(
      s.createUpload({ objectKey: keyFor(tenantUuid()), mime: "video/mp4", sizeBytes: 10 }),
    ).rejects.toThrow(/403/);
  });
});

describe("through the files endpoints", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("s3vid");
  });
  afterEach(() => setVideoStorageForTests(null));

  const rowsOf = async (ownerId: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.count(FileRow, { ownerId }));

  it("provider s3 with the privacy assessment unsigned: a request refuses and leaves no pending row", async () => {
    const fake = newFake();
    setVideoStorageForTests(storageOver(fake, { privacySigned: false }));
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    expect(
      await code(
        files.requestVideoUpload(
          { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 100 * MIB },
          as,
        ),
      ),
    ).toBe("failed_precondition");
    expect(await rowsOf(ownerId)).toBe(0);
    // A clip too (same seam).
    const attempt = newPublicId("skillAttempt");
    expect(
      await code(
        files.requestSkillClipUpload(
          { ownerId: attempt, name: "k.mp4", mime: "video/mp4", sizeBytes: 100 },
          as,
        ),
      ),
    ).toBe("failed_precondition");
    expect(await rowsOf(attempt)).toBe(0);
    expect(fake.calls).toEqual([]);
  });

  it("a storage failure after the row is committed takes the pending row out again", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    // Open, but S3 answers 403 (a wrong secret): the row was committed first, then dropped.
    setVideoStorageForTests(
      storageOver(newFake(), {
        target: { ...TARGET, secretAccessKey: "sentinel-wrong-secret-0a0b-never-printed" },
      }),
    );
    await expect(
      files.requestVideoUpload({ ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 }, as),
    ).rejects.toBeTruthy();
    expect(await rowsOf(ownerId)).toBe(0);
  });

  it("a refused request leaves an earlier pending upload's row untouched", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    setVideoStorageForTests(storageOver(newFake(), { privacySigned: false }));
    expect(
      await code(
        files.requestVideoUpload({ ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 }, as),
      ),
    ).toBe("failed_precondition");
    setVideoStorageForTests(null);
    expect(await rowsOf(ownerId)).toBe(1);
    await files.removeOwnedFiles({ ownerId, purpose: MATCH_VIDEO_PURPOSE }, as);
  });

  it("the local fake's link lifetime is 15 minutes (the expiry follows the storage)", async () => {
    const ownerId = newPublicId("videoMatch");
    const as = { authData: w.headCoach };
    const before = Date.now();
    const up = await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    const ttl = (Date.parse(up.expiresAt) - before) / 1000;
    expect(ttl).toBeGreaterThan(15 * 60 - 10);
    expect(ttl).toBeLessThanOrEqual(15 * 60 + 10);
    await files.removeOwnedFiles({ ownerId, purpose: MATCH_VIDEO_PURPOSE }, as);
  });

  it("with the real bucket open: upload in parts, resume, complete, hand the worker its link, remove", async () => {
    const fake = newFake();
    setVideoStorageForTests(storageOver(fake));
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    // 2 GiB - 1000: the largest video `files.size_bytes` (32 bits) holds, 32 parts of 64 MiB.
    const size = 2 * GIB - 1000;
    const before = Date.now();
    const up = await files.requestVideoUpload(
      { ownerId, name: "u10 vs sharks.mp4", mime: "video/mp4", sizeBytes: size },
      as,
    );
    expect(up.file.status).toBe("pending");
    expect(up.partSize).toBe(64 * MIB);
    expect(up.parts).toHaveLength(32);
    // The expiry is the real lifetime of the links: 60 minutes, not the local fake's 15.
    const ttl = (Date.parse(up.expiresAt) - before) / 1000;
    expect(ttl).toBeGreaterThan(3600 - 10);
    expect(ttl).toBeLessThanOrEqual(3600 + 10);
    // Half the parts arrive; the app is closed; a fresh set of links asks for the other half only.
    for (const p of up.parts.slice(0, 16)) expect(await fake.putPart(p.url, p.sizeBytes)).toBe(200);
    expect(await code(files.completeVideoUpload({ ownerId, fileId: up.file.id }, as))).toBe(
      "failed_precondition",
    );
    const again = await files.resignVideoUpload({ ownerId, fileId: up.file.id }, as);
    expect(again.pending).toBe(true);
    expect(again.uploadId).toBe(up.uploadId);
    expect(again.parts.map((p) => p.partNumber)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 17),
    );
    for (const p of again.parts) expect(await fake.putPart(p.url, p.sizeBytes)).toBe(200);
    const done = await files.completeVideoUpload({ ownerId, fileId: up.file.id }, as);
    expect(done.file.status).toBe("stored");
    expect(fake.objects.get(done.objectKey)!.size).toBe(size);
    // Completing again is the same answer.
    expect((await files.completeVideoUpload({ ownerId, fileId: up.file.id }, as)).file.status).toBe(
      "stored",
    );
    // The GPU worker's read: one presigned GET of the whole object.
    const input = await files.videoJobInputUrls({
      tenantId: w.tenantId,
      ownerId,
      fileId: up.file.id,
    });
    expect(input.parts).toHaveLength(1);
    expect(input.parts[0]).toMatchObject({ partNumber: 1, sizeBytes: size });
    expect(input.parts[0]!.url).toContain(`https://${HOST}/${done.objectKey}?`);
    expect(input.parts[0]!.url).not.toContain(KEY_SECRET);
    // Removed with its owner: object and row gone.
    expect(
      (await files.removeOwnedFiles({ ownerId, purpose: MATCH_VIDEO_PURPOSE }, as)).removed,
    ).toBe(1);
    expect(fake.objects.size).toBe(0);
    expect(await rowsOf(ownerId)).toBe(0);
  });

  it("a video over 8 GB is refused plainly and leaves no row", async () => {
    setVideoStorageForTests(storageOver(newFake()));
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    expect(
      await code(
        files.requestVideoUpload(
          { ownerId, name: "big.mp4", mime: "video/mp4", sizeBytes: 8 * GIB + 1 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(await rowsOf(ownerId)).toBe(0);
  });

  it("tenant erasure sweeps the academy's video prefixes in the real bucket, switch on or off; with no bucket it logs and goes on", async () => {
    const t = newPublicId("tenant");
    const uuid = fromPublicId("tenant", t);
    const other = tenantUuid();
    let n = 0;
    const msg = (kind: TenantErasureRequestedV1["kind"]) => ({
      version: 1 as const,
      dedupeKey: `erasure:${t}:video-bucket:${kind}:${++n}`,
      tenantId: t,
      kind,
      source: "owner",
      eraseAfter: null,
      occurredAt: new Date().toISOString(),
    });
    const fake = newFake();
    const mine = [keyFor(uuid), keyFor(uuid, "skills")];
    const theirs = keyFor(other);
    for (const k of [...mine, theirs]) fake.objects.set(k, { size: 1, etag: "x" });
    // No bucket set up here: nothing is deleted and the pass still finishes (there is nothing to erase).
    setVideoStorageForTests(storageOver(fake, { target: null }));
    await onTenantErasure(msg("due"));
    expect(fake.objects.size).toBe(3);
    // The privacy switch off does not stop an erasure: this academy's prefixes go, the other
    // academy's video stays.
    setVideoStorageForTests(storageOver(fake, { privacySigned: false }));
    await onTenantErasure(msg("due"));
    expect([...fake.objects.keys()]).toEqual([theirs]);
  });
});

describe("deleting video reaches the real bucket whatever the provider flag says", () => {
  it("a purge and tenant erasure also sweep the real bucket when the primary is the fake", async () => {
    const fake = newFake();
    const open = storageOver(fake);
    const tenant = tenantUuid();
    const key = keyFor(tenant);
    const up = await open.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 10 });
    await fake.putPart(up.parts[0]!.url, 10);
    await open.completedSize(key, 10, up.partSize);
    const calls: string[] = [];
    const primary = {
      name: "fake" as const,
      partSizeFor: () => 8 * MIB,
      assertReady: () => Promise.resolve(),
      createUpload: () => Promise.reject(new Error("not used")),
      completedSize: () => Promise.resolve(null),
      stageLocal: () => Promise.reject(new Error("not used")),
      readUrls: () => Promise.resolve([]),
      readObject: () => Promise.reject(new Error("not used")),
      writeObject: () => Promise.reject(new Error("not used")),
      remove: async () => void calls.push("remove"),
      removeTenantObjects: async () => (calls.push("tenant"), 0),
      countTenantObjects: async () => 0,
    };
    // Provider rolled back to fake, privacy switch off: the real bucket is still swept.
    const closed = storageOver(fake, { privacySigned: false });
    const s = withRealBucketDeletion(primary, closed);
    await s.remove(key, 10, up.partSize);
    expect(calls).toEqual(["remove"]);
    expect(fake.objects.has(key)).toBe(false);
    const again = await open.createUpload({
      objectKey: keyFor(tenant),
      mime: "video/mp4",
      sizeBytes: 10,
    });
    await fake.putPart(again.parts[0]!.url, 10);
    expect(await s.removeTenantObjects(tenant)).toBeGreaterThan(0);
    expect(fake.uploads.size).toBe(0);
  });

  it("a real bucket that is not set up is skipped; any other error is not", async () => {
    const primary = {
      name: "fake" as const,
      partSizeFor: () => 8 * MIB,
      assertReady: () => Promise.resolve(),
      createUpload: () => Promise.reject(new Error("not used")),
      completedSize: () => Promise.resolve(null),
      stageLocal: () => Promise.reject(new Error("not used")),
      readUrls: () => Promise.resolve([]),
      readObject: () => Promise.reject(new Error("not used")),
      writeObject: () => Promise.reject(new Error("not used")),
      remove: () => Promise.resolve(),
      removeTenantObjects: () => Promise.resolve(0),
      countTenantObjects: () => Promise.resolve(0),
    };
    const unset = withRealBucketDeletion(primary, storageOver(newFake(), { target: null }));
    await unset.remove(keyFor(tenantUuid()), 10, 8 * MIB);
    expect(await unset.removeTenantObjects(tenantUuid())).toBe(0);
    const broken = withRealBucketDeletion(primary, {
      ...primary,
      remove: () => Promise.reject(new Error("s3 delete 500")),
    });
    await expect(broken.remove(keyFor(tenantUuid()), 10, 8 * MIB)).rejects.toThrow("s3 delete 500");
  });

  it("a session's copy (ACA-2831) reads and writes the primary store only, never the real bucket swept beside it", async () => {
    const calls: string[] = [];
    const bytes = (async function* () {
      yield new Uint8Array([1, 2, 3]);
    })();
    // The primary and the real bucket each answer a copy with their own words: only the primary's may come back.
    const s = withRealBucketDeletion(
      Object.assign(new LocalFakeVideoStorage(), {
        readObject: async () => (calls.push("read"), bytes),
        writeObject: async () => (calls.push("write"), { sizeBytes: 3 }),
      }),
      Object.assign(new LocalFakeVideoStorage(), {
        readObject: async () => (calls.push("real read"), bytes),
        writeObject: async () => (calls.push("real write"), { sizeBytes: 0 }),
      }),
    );
    const tenant = tenantUuid();
    expect(await s.readObject(keyFor(tenant), 3, 8 * MIB)).toBe(bytes);
    expect(
      await s.writeObject(
        { objectKey: keyFor(tenant), mime: "video/mp4", tenantId: tenant },
        bytes,
        10,
      ),
    ).toEqual({ sizeBytes: 3 });
    expect(calls).toEqual(["read", "write"]);
  });

  it("a mapped bucket whose keys are unreadable fails a deletion (retried), it is not 'nothing to delete'", async () => {
    const fake = newFake();
    const mappedNoKeys = storageOver(fake, { target: null, bucketMapped: true });
    const key = keyFor(tenantUuid());
    await expect(mappedNoKeys.remove(key, 10, 8 * MIB)).rejects.toThrow(/unreadable/);
    await expect(mappedNoKeys.removeTenantObjects(tenantUuid())).rejects.toThrow(/unreadable/);
    // Through the wrapper too: not skipped as a "not configured" refusal.
    const primary = new LocalFakeVideoStorage();
    const wrapped = withRealBucketDeletion(primary, mappedNoKeys);
    await expect(wrapped.remove(key, 10, 8 * MIB)).rejects.toThrow(/unreadable/);
    // Every other call still gets the one closed refusal.
    expect(
      await code(mappedNoKeys.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 10 })),
    ).not.toBe("ok");
    // No bucket mapped at all (the default of an environment with none): nothing to delete.
    const unmapped = storageOver(fake, { target: null, bucketMapped: false });
    await expect(
      withRealBucketDeletion(primary, unmapped).remove(key, 10, 8 * MIB),
    ).resolves.toBeUndefined();
  });

  it("with the real bucket as the primary, deleting also removes the fake's parts; a missing part is skipped", async () => {
    const fake = newFake();
    const real = storageOver(fake);
    const fakeLocal = new LocalFakeVideoStorage();
    const key = keyFor(tenantUuid());
    // A video uploaded while the provider was still the fake: one part in the private bucket.
    await careFiles.upload(`${key}/p/1`, Buffer.alloc(10), { contentType: "video/mp4" });
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    const s = withRealBucketDeletion(real, fakeLocal);
    await s.remove(key, 10, 8 * MIB);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(false);
    // A file that never had fake parts (uploaded straight to the real bucket): nothing to skip over.
    await expect(s.remove(keyFor(tenantUuid()), 100 * MIB, 64 * MIB)).resolves.toBeUndefined();
  });

  it("a fake-stored file of several parts loses every part when the provider is s3 (K10)", async () => {
    const real = storageOver(newFake());
    const s = withRealBucketDeletion(real, new LocalFakeVideoStorage());
    const key = keyFor(tenantUuid());
    // 20 MiB under the fake is three 8 MiB parts; under the real layout it is one 64 MiB part, so
    // a removal that used the caller's (the real) part size would remove only part 1.
    const size = 20 * MIB;
    for (const n of [1, 2, 3])
      await careFiles.upload(`${key}/p/${n}`, Buffer.alloc(10), { contentType: "video/mp4" });
    await s.remove(key, size, s.partSizeFor(size));
    for (const n of [1, 2, 3]) expect(await careFiles.exists(`${key}/p/${n}`)).toBe(false);
  });
});

/*
 * The Doha bucket (ADR 0073, provider "gcs"; gcs-video.ts has the store's own tests under plain
 * vitest). Here: the wiring in the service — the production source refuses, the refusal is the one
 * the callers know, the caller's academy comes from its tenant id, the files endpoints hand out
 * one resumable session, and deletion reaches the Doha bucket whichever store the flag picks.
 */
const GCS_BUCKET = "academorix-video-test-doha";
const gcsOver = (gcs: FakeGcs, over: Partial<GcsVideoSource> = {}) =>
  gcsVideoStorage(async () => ({
    privacySigned: true,
    bucket: { bucket: GCS_BUCKET, location: VIDEO_GCS_LOCATION },
    identity: fakeGcsIdentity(),
    fetch: gcs.fetch,
    ...over,
  }));

describe("the Doha bucket behind the seam", () => {
  it("the production source refuses in tests: privacy off, no bucket mapped, not on GCP; deletion skips it", async () => {
    const s = gcsVideoStorage();
    expect(s.name).toBe("gcs");
    for (const call of [
      () => s.assertReady(),
      () => s.createUpload({ objectKey: keyFor(tenantUuid()), mime: "video/mp4", sizeBytes: 1 }),
      () => s.completedSize(keyFor(tenantUuid())),
      () => s.readUrls(keyFor(tenantUuid()), 1, 1, 60),
      () => s.stageLocal(),
      () => s.remove(keyFor(tenantUuid())),
      () => s.removeTenantObjects(tenantUuid()),
      () => s.countTenantObjects(tenantUuid()),
    ])
      expect(await refusal(call())).toBe(REFUSED);
    expect(VIDEO_GCS_BUCKET_BY_ENV_NAME).toEqual({});
    expect(gcsVideoBucketFor("production-gcp")).toBeNull();
  });

  it("the bucket map takes me-central1 only, exact environment names only", () => {
    const doha = { bucket: GCS_BUCKET, location: "me-central1" };
    expect(gcsVideoBucketFor("staging-gcp", { "staging-gcp": doha })).toEqual(doha);
    expect(gcsVideoBucketFor("staging", { "staging-gcp": doha })).toBeNull();
    expect(gcsVideoBucketFor("toString", { "staging-gcp": doha })).toBeNull();
    expect(() =>
      gcsVideoBucketFor("staging-gcp", {
        "staging-gcp": { bucket: GCS_BUCKET, location: "europe-west1" },
      }),
    ).toThrow(/stays in me-central1/);
  });

  it("the caller's academy comes from its tenant id: a key under another academy is refused", async () => {
    const gcs = new FakeGcs(GCS_BUCKET);
    const s = gcsOver(gcs);
    const t = newPublicId("tenant");
    const mine = fromPublicId("tenant", t);
    const ok = await s.createUpload({
      objectKey: keyFor(mine),
      mime: "video/mp4",
      sizeBytes: 10,
      tenantId: t,
    });
    expect(ok.resumable).toBeDefined();
    expect(
      await code(
        s.createUpload({
          objectKey: keyFor(tenantUuid()),
          mime: "video/mp4",
          sizeBytes: 10,
          tenantId: t,
        }),
      ),
    ).toMatch(/outside the caller's academy/);
    expect(gcs.sessions.size).toBe(1);
  });

  it("deletion reaches the Doha bucket with the fake as the primary and the switch off; unmapped, it is skipped", async () => {
    const gcs = new FakeGcs(GCS_BUCKET);
    const tenant = tenantUuid();
    const key = keyFor(tenant);
    // The Doha bucket keeps each original under raw/ (gcs-video.ts).
    gcs.objects.set(`raw/${key}`, { size: 10, contentType: "video/mp4" });
    gcs.objects.set(`raw/${keyFor(tenant, "skills")}`, { size: 10, contentType: "video/mp4" });
    const closed = gcsOver(gcs, { privacySigned: false });
    const s = withRealBucketDeletion(
      new LocalFakeVideoStorage(),
      closed,
      gcsOver(gcs, { bucket: null }),
    );
    await s.remove(key, 10, 8 * MIB);
    expect(gcs.objects.has(`raw/${key}`)).toBe(false);
    expect(await s.countTenantObjects(tenant)).toBe(1);
    expect(await s.removeTenantObjects(tenant)).toBe(1);
    expect(await s.countTenantObjects(tenant)).toBe(0);
    // A mapped bucket this runtime can't act for: the deletion fails (retried), never "nothing there".
    const noIdentity = withRealBucketDeletion(
      new LocalFakeVideoStorage(),
      gcsOver(gcs, { identity: null }),
    );
    await expect(noIdentity.remove(key, 10, 8 * MIB)).rejects.toThrow(/deletion will be retried/);
  });
});

describe("the Doha bucket through the files endpoints", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("gcsvid");
  });
  afterEach(() => setVideoStorageForTests(null));

  const rowsOf = async (ownerId: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.count(FileRow, { ownerId }));

  it("switch off: a request refuses, leaves no row and never reaches GCS", async () => {
    const gcs = new FakeGcs(GCS_BUCKET);
    setVideoStorageForTests(gcsOver(gcs, { privacySigned: false }));
    const ownerId = newPublicId("videoMatch");
    expect(
      await code(
        files.requestVideoUpload(
          { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 100 * MIB },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await rowsOf(ownerId)).toBe(0);
    expect(gcs.calls).toEqual([]);
  });

  it("open: one resumable session under the academy's prefix, complete, a signed read for the worker, removed with its owner", async () => {
    const gcs = new FakeGcs(GCS_BUCKET);
    setVideoStorageForTests(gcsOver(gcs));
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    const size = 2 * GIB - 1000;
    const before = Date.now();
    const up = await files.requestVideoUpload(
      { ownerId, name: "u10 vs sharks.mp4", mime: "video/mp4", sizeBytes: size },
      as,
    );
    expect(up.file.status).toBe("pending");
    expect(up.parts).toEqual([]);
    expect(up.resumable?.chunkBytes).toBe(GCS_CHUNK_BYTES);
    const ttl = (Date.parse(up.expiresAt) - before) / 1000;
    expect(ttl).toBeGreaterThan(GCS_SESSION_TTL_S - 10);
    expect(ttl).toBeLessThanOrEqual(GCS_SESSION_TTL_S + 10);
    // The session is for this academy's object only, its size pinned.
    const first = must([...gcs.sessions.values()][0], "an upload session");
    expect(first.name.startsWith(`raw/${fromPublicId("tenant", w.tenantId)}/video/`)).toBe(true);
    expect(first.size).toBe(size);
    // The app asks again (a replay, an origin): a new session for the same object, origin bound.
    const again = await files.resignVideoUpload(
      { ownerId, fileId: up.file.id, origin: "https://console.academorix.com" },
      as,
    );
    expect(again.pending).toBe(true);
    expect(again.parts).toEqual([]);
    const start = gcs.calls.filter((c) => c.method === "POST").at(-1)!;
    expect(start.headers["origin"]).toBe("https://console.academorix.com");
    // Not complete until the last byte lands.
    expect(gcs.upload(again.resumable!.url, GCS_CHUNK_BYTES)).toBe(308);
    expect(await code(files.completeVideoUpload({ ownerId, fileId: up.file.id }, as))).toBe(
      "failed_precondition",
    );
    expect(gcs.upload(again.resumable!.url)).toBe(200);
    const done = await files.completeVideoUpload({ ownerId, fileId: up.file.id }, as);
    expect(done.file.status).toBe("stored");
    // The row keeps the academy key; the bucket object is that key under raw/.
    expect(gcs.objects.get(`raw/${done.objectKey}`)?.size).toBe(size);
    // A replay after completion hands out nothing to upload.
    const after = await files.resignVideoUpload({ ownerId, fileId: up.file.id }, as);
    expect(after.pending).toBe(false);
    expect(after.resumable).toBeUndefined();
    // The worker's read: one short signed GET of the whole object, no token in it.
    const input = await files.videoJobInputUrls({
      tenantId: w.tenantId,
      ownerId,
      fileId: up.file.id,
    });
    expect(input.parts).toHaveLength(1);
    const raw = must(input.parts[0], "the read link");
    expect(raw.url).toContain(`https://storage.googleapis.com/${GCS_BUCKET}/raw/`);
    expect(raw.url).toContain("X-Goog-Signature=");
    // Removed with its owner: object and row gone.
    expect(
      (await files.removeOwnedFiles({ ownerId, purpose: MATCH_VIDEO_PURPOSE }, as)).removed,
    ).toBe(1);
    expect(gcs.objects.size).toBe(0);
    expect(await rowsOf(ownerId)).toBe(0);
  });

  it("job outputs with the Doha store: create-only signed PUTs in derived/ per attempt, read back bounded, swept but a live blurred copy", async () => {
    const gcs = new FakeGcs(GCS_BUCKET);
    setVideoStorageForTests(gcsOver(gcs));
    const jobId = newPublicId("videoJob");
    const t = fromPublicId("tenant", w.tenantId);
    const j = fromPublicId("videoJob", jobId);
    // Without the job's attempt there is no Doha output URL.
    expect(
      await code(files.videoJobOutputUrls({ tenantId: w.tenantId, jobId, names: ["result.json"] })),
    ).toBe("invalid_argument");
    const out = await files.videoJobOutputUrls({
      tenantId: w.tenantId,
      jobId,
      names: ["result.json", "blurred.mp4"],
      blur: true,
      attempt: 2,
    });
    const byName = new Map(out.urls.map((u) => [u.name, u]));
    const put = must(byName.get("result.json"), "the result link");
    expect(decodeURIComponent(new URL(put.url).pathname)).toBe(
      `/${GCS_BUCKET}/derived/${t}/${j}/2/result.json`,
    );
    expect(put.headers).toEqual({
      "content-type": "application/json",
      "x-goog-if-generation-match": "0",
    });
    expect(byName.get("blurred.mp4")?.headers?.["content-type"]).toBe("video/mp4");
    // A blur job writes its result and copy only; another name is refused.
    expect(
      await code(
        files.videoJobOutputUrls({
          tenantId: w.tenantId,
          jobId,
          names: ["hlc_AbCdEfGh12.mp4"],
          blur: true,
          attempt: 2,
        }),
      ),
    ).toBe("invalid_argument");
    // The worker's side: create once, never overwrite.
    const body = new TextEncoder().encode('{"schemaVersion":1}');
    const putHeaders = must(put.headers, "the result link's headers");
    expect(gcs.put(put.url, putHeaders, body, new Date())).toBe(200);
    expect(gcs.put(put.url, putHeaders, body, new Date())).toBe(412);
    const blurred = must(byName.get("blurred.mp4"), "the blurred copy's link");
    const blurredHeaders = must(blurred.headers, "the blurred copy's headers");
    expect(gcs.put(blurred.url, blurredHeaders, new Uint8Array(42), new Date())).toBe(200);
    expect(
      (await files.readVideoJobResult({ tenantId: w.tenantId, jobId, attempt: 2 })).result,
    ).toEqual({ schemaVersion: 1 });
    expect(
      (await files.readVideoJobResult({ tenantId: w.tenantId, jobId, attempt: 1 })).result,
    ).toBeNull();
    // The GPU job's input: one signed GET of the blurred copy in derived/, never raw/.
    const input = await files.videoJobDerivedInputUrl({
      tenantId: w.tenantId,
      jobId,
      attempt: 2,
      ttlSeconds: 900,
    });
    expect(input.parts).toHaveLength(1);
    const read = must(input.parts[0], "the blurred copy's read link");
    expect(read.sizeBytes).toBe(42);
    const path = decodeURIComponent(new URL(read.url).pathname);
    expect(path).toBe(`/${GCS_BUCKET}/derived/${t}/${j}/2/blurred.mp4`);
    expect(new URL(read.url).searchParams.get("X-Goog-Expires")).toBe("900");
    expect(
      await code(
        files.videoJobDerivedInputUrl({ tenantId: w.tenantId, jobId, attempt: 1, ttlSeconds: 900 }),
      ),
    ).toBe("not_found");
    // Settling keeps a live blurred copy; the blur's expiry removes it.
    await files.removeVideoJobOutputs({ tenantId: w.tenantId, jobId, keepBlurred: true });
    expect([...gcs.objects.keys()]).toEqual([`derived/${t}/${j}/2/blurred.mp4`]);
    await files.removeVideoJobOutputs({ tenantId: w.tenantId, jobId });
    expect(gcs.objects.size).toBe(0);
  });

  it("tenant erasure sweeps the academy's prefixes in the Doha bucket, switch off too, and nothing of another academy", async () => {
    const t = newPublicId("tenant");
    const uuid = fromPublicId("tenant", t);
    const gcs = new FakeGcs(GCS_BUCKET);
    const theirs = `raw/${keyFor(tenantUuid())}`;
    for (const k of [
      `raw/${keyFor(uuid)}`,
      `raw/${keyFor(uuid, "skills")}`,
      // The bare layout before phase B and a derived/ blurred copy go too.
      keyFor(uuid),
      `derived/${uuid}/${tenantUuid()}/1/blurred.mp4`,
      theirs,
    ])
      gcs.objects.set(k, { size: 1, contentType: "video/mp4" });
    setVideoStorageForTests(gcsOver(gcs, { privacySigned: false }));
    await onTenantErasure({
      version: 1 as const,
      dedupeKey: `erasure:${t}:gcs-video-bucket:due`,
      tenantId: t,
      kind: "due",
      source: "owner",
      eraseAfter: null,
      occurredAt: new Date().toISOString(),
    });
    expect([...gcs.objects.keys()]).toEqual([theirs]);
  });
});
