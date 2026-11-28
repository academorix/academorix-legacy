// Academorix file contract:
// Purpose: proves the Doha video store: refuses until it may run and outside me-central1, starts one pinned resumable session per object, keeps academies apart, signs short reads keylessly and deletes on erasure, against an in-memory GCS.
// Boundary: no network, no real bucket, no real token; pure (no Encore runtime), so plain vitest runs it.
// Runtime: vitest
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md

import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { FAKE_GCS_EMAIL, FAKE_GCS_TOKEN, FakeGcs, fakeGcsIdentity } from "./fake-gcs";
import {
  checkGcsVideoBuckets,
  checkVideoKey,
  GCS_CHUNK_BYTES,
  GCS_SESSION_TTL_S,
  GcsError,
  GcsResumableVideoStorage,
  metadataIdentity,
  signedGcsGetUrl,
  uploadOrigin,
  VIDEO_GCS_LOCATION,
  type FetchLike,
  type GcsVideoSource,
} from "./gcs-video";

const BUCKET = "academorix-video-test-doha";
const DOHA = { bucket: BUCKET, location: VIDEO_GCS_LOCATION };

class NotConfigured extends Error {
  readonly code = "files_video_storage_not_configured";
}
class LocalOnly extends Error {
  readonly code = "files_local_video_staging_runs_on_developer_machine";
}
const refusals = { notConfigured: () => new NotConfigured(), localOnly: () => new LocalOnly() };

const storeOver = (gcs: FakeGcs, over: Partial<GcsVideoSource> = {}) =>
  new GcsResumableVideoStorage(
    async () => ({
      privacySigned: true,
      bucket: DOHA,
      identity: fakeGcsIdentity(),
      fetch: gcs.fetch,
      now: () => new Date("2026-11-27T12:00:00Z"),
      ...over,
    }),
    refusals,
    // The service passes `fromPublicId("tenant", …)`; here the tenant id is the uuid with a tag.
    (t) => t.replace(/^ten:/, ""),
  );

const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof NotConfigured) return "refused";
    if (e instanceof LocalOnly) return "local-only";
    return `error: ${(e as Error).message}`;
  }
};

const keyFor = (tenant: string, area: "video" | "skills" = "video") =>
  `${tenant}/${area}/${randomUUID()}`;

const gatedCalls = (s: GcsResumableVideoStorage) => [
  () => s.createUpload({ objectKey: keyFor(randomUUID()), mime: "video/mp4", sizeBytes: 100 }),
  () => s.completedSize(keyFor(randomUUID())),
  () => s.readUrls(keyFor(randomUUID()), 100, GCS_CHUNK_BYTES, 3600),
  () => s.assertReady(),
];

describe("config validation: the bucket stays in me-central1", () => {
  it("accepts a valid bucket in me-central1 and answers the map unchanged", () => {
    const map = { "production-gcp": DOHA };
    expect(checkGcsVideoBuckets(map)).toBe(map);
    expect(checkGcsVideoBuckets({})).toEqual({});
  });

  it("refuses every other location, a multi-region, a capitalised spelling and a bad name", () => {
    for (const location of ["europe-west1", "me-central2", "us-central1", "ME", "ME-CENTRAL1", ""])
      expect(() => checkGcsVideoBuckets({ staging: { bucket: BUCKET, location } })).toThrow(
        /refused; match video stays in me-central1/,
      );
    for (const bucket of ["", "A", "Bad_Bucket", "-x-", "a".repeat(64)])
      expect(() => checkGcsVideoBuckets({ staging: { bucket, location: "me-central1" } })).toThrow(
        /not a valid bucket name/,
      );
  });
});

describe("the Doha store refuses until it may run", () => {
  it("privacy assessment not signed: create, complete, read and readiness refuse and GCS is never called", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs, { privacySigned: false });
    for (const c of gatedCalls(s)) expect(await outcome(c())).toBe("refused");
    expect(gcs.calls).toEqual([]);
    expect(s.name).toBe("gcs");
    expect(s.partSizeFor()).toBe(GCS_CHUNK_BYTES);
  });

  it("no bucket for the environment, no runtime identity, or a source that throws: refused", async () => {
    const gcs = new FakeGcs(BUCKET);
    for (const s of [
      storeOver(gcs, { bucket: null }),
      storeOver(gcs, { identity: null }),
      new GcsResumableVideoStorage(async () => {
        throw new Error("flag store down");
      }, refusals),
    ])
      for (const c of gatedCalls(s)) expect(await outcome(c())).toBe("refused");
    expect(gcs.calls).toEqual([]);
  });

  it("a bucket GCS reports outside me-central1 (or multi-region) refuses before any session", async () => {
    for (const [location, locationType] of [
      ["EUROPE-WEST1", "region"],
      ["ME-CENTRAL2", "region"],
      ["ASIA", "multi-region"],
      ["ME-CENTRAL1", "dual-region"],
    ] as const) {
      const gcs = new FakeGcs(BUCKET);
      gcs.location = location;
      gcs.locationType = locationType;
      const s = storeOver(gcs);
      expect(await outcome(s.assertReady())).toBe("refused");
      expect(
        await outcome(
          s.createUpload({ objectKey: keyFor(randomUUID()), mime: "video/mp4", sizeBytes: 10 }),
        ),
      ).toBe("refused");
      expect(gcs.calls.every((c) => c.method === "GET")).toBe(true);
      expect(gcs.sessions.size).toBe(0);
    }
  });

  it("a configured location other than me-central1 refuses even if validation were skipped", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs, { bucket: { bucket: BUCKET, location: "europe-west1" } });
    expect(await outcome(s.assertReady())).toBe("refused");
    expect(gcs.calls).toEqual([]);
  });

  it("confirms the bucket's location once per store", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    await s.assertReady();
    await s.assertReady();
    expect(gcs.calls.filter((c) => c.url.includes("fields=location")).length).toBe(1);
  });

  it("never stages a file locally, even when open", async () => {
    const s = storeOver(new FakeGcs(BUCKET));
    expect(await outcome(s.stageLocal())).toBe("local-only");
    expect(
      await outcome(storeOver(new FakeGcs(BUCKET), { privacySigned: false }).stageLocal()),
    ).toBe("refused");
  });
});

describe("resumable sessions", () => {
  it("one session for one object: size and type pinned, create-only, origin bound, no parts", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const tenant = randomUUID();
    const key = keyFor(tenant);
    const size = 3 * 1024 * 1024 * 1024;
    const up = await s.createUpload({
      objectKey: key,
      mime: "video/mp4",
      sizeBytes: size,
      tenantId: `ten:${tenant}`,
      origin: "https://oryx.academorix.com",
    });
    expect(up.parts).toEqual([]);
    expect(up.partSize).toBe(GCS_CHUNK_BYTES);
    expect(up.ttlSeconds).toBe(GCS_SESSION_TTL_S);
    expect(up.uploadId).toBe("gcs-resumable");
    expect(up.resumable?.chunkBytes).toBe(GCS_CHUNK_BYTES);
    expect(GCS_CHUNK_BYTES % (256 * 1024)).toBe(0);
    const url = up.resumable!.url;
    expect(url.startsWith(`https://storage.googleapis.com/upload/storage/v1/b/${BUCKET}/o?`)).toBe(
      true,
    );
    // The uploadId label never echoes the session's own id.
    expect(url).not.toContain(up.uploadId);
    const start = gcs.calls.find((c) => c.method === "POST")!;
    const q = new URL(start.url).searchParams;
    expect(q.get("uploadType")).toBe("resumable");
    expect(q.get("name")).toBe(key);
    expect(q.get("ifGenerationMatch")).toBe("0");
    expect(start.headers["x-upload-content-length"]).toBe(String(size));
    expect(start.headers["x-upload-content-type"]).toBe("video/mp4");
    expect(start.headers["origin"]).toBe("https://oryx.academorix.com");
    expect(start.headers["authorization"]).toBe(`Bearer ${FAKE_GCS_TOKEN}`);
    const [session] = [...gcs.sessions.values()];
    expect(session).toMatchObject({ name: key, size, mime: "video/mp4" });
  });

  it("not complete until the last byte lands; then the stored size; a retry after that gets no session", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const key = keyFor(randomUUID());
    const size = GCS_CHUNK_BYTES * 2 + 5;
    const up = await s.createUpload({ objectKey: key, mime: "video/quicktime", sizeBytes: size });
    expect(await s.completedSize(key)).toBeNull();
    expect(gcs.upload(up.resumable!.url, GCS_CHUNK_BYTES)).toBe(308);
    expect(await s.completedSize(key)).toBeNull();
    expect(gcs.upload(up.resumable!.url)).toBe(200);
    expect(await s.completedSize(key)).toBe(size);
    const again = await s.createUpload({
      objectKey: key,
      mime: "video/quicktime",
      sizeBytes: size,
    });
    expect(again.resumable).toBeUndefined();
    expect(again.parts).toEqual([]);
    expect(gcs.sessions.size).toBe(0);
  });

  it("the pinned size: a session can't finish with another total, and an object of another size is never overwritten", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const key = keyFor(randomUUID());
    const up = await s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 100 });
    expect(gcs.upload(up.resumable!.url, 200, 200)).toBe(400);
    gcs.objects.set(key, { size: 99, contentType: "video/mp4" });
    expect(
      await outcome(s.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 100 })),
    ).toMatch(/different object is already stored/);
  });

  it("an origin that is not a plain https origin is not sent", async () => {
    for (const bad of [
      "http://oryx.academorix.com",
      "https://oryx.academorix.com/path",
      "https://user:pw@oryx.academorix.com",
      "javascript:alert(1)",
      "",
      42,
    ])
      expect(uploadOrigin(bad)).toBeUndefined();
    expect(uploadOrigin("https://console.academorix.com")).toBe("https://console.academorix.com");
    const gcs = new FakeGcs(BUCKET);
    await storeOver(gcs).createUpload({
      objectKey: keyFor(randomUUID()),
      mime: "video/mp4",
      sizeBytes: 10,
      origin: "https://evil.example/x",
    });
    expect(gcs.calls.find((c) => c.method === "POST")!.headers["origin"]).toBeUndefined();
  });

  it("a failed session start says GCS's reason only, never a URL or token", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const key = keyFor(randomUUID());
    const failing: FetchLike = async (url, init) =>
      init?.method === "POST"
        ? new Response(JSON.stringify({ error: { errors: [{ reason: "forbidden" }] } }), {
            status: 403,
          })
        : gcs.fetch(url, init);
    const t = storeOver(gcs, { fetch: failing });
    await s.assertReady();
    const err = await t.createUpload({ objectKey: key, mime: "video/mp4", sizeBytes: 10 }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GcsError);
    expect((err as GcsError).message).toBe("GCS: forbidden (HTTP 403)");
    expect((err as GcsError).message).not.toContain("https://");
    expect((err as GcsError).message).not.toContain(FAKE_GCS_TOKEN);
  });

  it("a session URI that is not this bucket's upload URL is refused", async () => {
    const gcs = new FakeGcs(BUCKET);
    const elsewhere: FetchLike = async (url, init) =>
      init?.method === "POST"
        ? new Response(null, {
            status: 200,
            headers: { location: "https://attacker.example/upload?upload_id=x" },
          })
        : gcs.fetch(url, init);
    const err = await storeOver(gcs, { fetch: elsewhere })
      .createUpload({ objectKey: keyFor(randomUUID()), mime: "video/mp4", sizeBytes: 10 })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((err as GcsError).reason).toBe("session_location_unexpected");
    expect((err as Error).message).not.toContain("attacker");
  });
});

describe("academies stay apart", () => {
  it("an object key outside the caller's academy, or not a video key, never reaches GCS", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    await s.assertReady();
    const before = gcs.calls.length;
    const mine = randomUUID();
    const theirs = randomUUID();
    expect(
      await outcome(
        s.createUpload({
          objectKey: keyFor(theirs),
          mime: "video/mp4",
          sizeBytes: 10,
          tenantId: `ten:${mine}`,
        }),
      ),
    ).toMatch(/outside the caller's academy/);
    for (const bad of [
      `${mine}/docs/${randomUUID()}`,
      `${mine}/video/${randomUUID()}/p/1`,
      `../${mine}/video/${randomUUID()}`,
      `video/${randomUUID()}`,
      "",
    ]) {
      expect(
        await outcome(s.createUpload({ objectKey: bad, mime: "video/mp4", sizeBytes: 1 })),
      ).toMatch(/not an academy video key/);
      expect(await outcome(s.readUrls(bad, 1, 1, 60))).toMatch(/not an academy video key/);
      expect(await outcome(s.remove(bad))).toMatch(/not an academy video key/);
    }
    expect(gcs.calls.length).toBe(before);
    expect(() => checkVideoKey(`${mine}/skills/${randomUUID()}`, mine)).not.toThrow();
  });

  it("tenant erasure removes one academy's video and skills objects, page by page, and nothing else", async () => {
    const gcs = new FakeGcs(BUCKET);
    gcs.pageSize = 2;
    const s = storeOver(gcs);
    const a = randomUUID();
    const b = randomUUID();
    const aKeys = [keyFor(a), keyFor(a), keyFor(a), keyFor(a, "skills"), keyFor(a, "skills")];
    const bKeys = [keyFor(b), keyFor(b, "skills")];
    for (const k of [...aKeys, ...bKeys]) gcs.objects.set(k, { size: 1, contentType: "video/mp4" });
    // Something else under the academy's prefix is not the video store's to remove.
    gcs.objects.set(`${a}/exports/report.pdf`, { size: 1, contentType: "application/pdf" });
    expect(await s.countTenantObjects(a)).toBe(5);
    expect(await s.removeTenantObjects(a)).toBe(5);
    expect(await s.countTenantObjects(a)).toBe(0);
    expect([...gcs.objects.keys()].sort()).toEqual([...bKeys, `${a}/exports/report.pdf`].sort());
    for (const bad of ["", "abc", `${a}/`, `${a.slice(0, 8)}`])
      expect(await outcome(s.removeTenantObjects(bad))).toMatch(/needs a tenant uuid/);
  });
});

describe("deletion and reads", () => {
  it("deletion works with the privacy switch off, so closing it never traps video", async () => {
    const gcs = new FakeGcs(BUCKET);
    const tenant = randomUUID();
    const key = keyFor(tenant);
    gcs.objects.set(key, { size: 10, contentType: "video/mp4" });
    gcs.objects.set(keyFor(tenant, "skills"), { size: 10, contentType: "video/mp4" });
    const closed = storeOver(gcs, { privacySigned: false });
    await closed.remove(key);
    expect(gcs.objects.has(key)).toBe(false);
    // Removing what is already gone is not a failure.
    await closed.remove(key);
    expect(await closed.removeTenantObjects(tenant)).toBe(1);
    expect(await closed.countTenantObjects(tenant)).toBe(0);
    // Deletion never asks where the bucket is: it must work wherever the bytes are.
    expect(gcs.calls.some((c) => c.url.includes("fields=location"))).toBe(false);
  });

  it("no bucket: deletion is the refusal (nothing to delete); a bucket without identity fails to be retried", async () => {
    const gcs = new FakeGcs(BUCKET);
    expect(await outcome(storeOver(gcs, { bucket: null }).remove(keyFor(randomUUID())))).toBe(
      "refused",
    );
    expect(
      await outcome(storeOver(gcs, { identity: null }).removeTenantObjects(randomUUID())),
    ).toMatch(/deletion will be retried/);
  });

  it("a GCS failure while deleting throws (the caller keeps its rows and retries)", async () => {
    const gcs = new FakeGcs(BUCKET);
    const broken: FetchLike = async () => new Response("{}", { status: 503 });
    expect(await outcome(storeOver(gcs, { fetch: broken }).remove(keyFor(randomUUID())))).toMatch(
      /HTTP 503/,
    );
  });

  it("reads: one short V4 signed GET signed by the runtime account, no token or key in it", async () => {
    const gcs = new FakeGcs(BUCKET);
    const identity = fakeGcsIdentity();
    const s = storeOver(gcs, { identity });
    const key = keyFor(randomUUID());
    const [part, ...rest] = await s.readUrls(key, 1234, GCS_CHUNK_BYTES, 3600);
    expect(rest).toEqual([]);
    expect(part!.sizeBytes).toBe(1234);
    const u = new URL(part!.url);
    expect(u.host).toBe("storage.googleapis.com");
    expect(decodeURIComponent(u.pathname)).toBe(`/${BUCKET}/${key}`);
    expect(u.searchParams.get("X-Goog-Algorithm")).toBe("GOOG4-RSA-SHA256");
    expect(u.searchParams.get("X-Goog-Credential")).toBe(
      `${FAKE_GCS_EMAIL}/20261127/auto/storage/goog4_request`,
    );
    expect(u.searchParams.get("X-Goog-Date")).toBe("20261127T120000Z");
    expect(u.searchParams.get("X-Goog-Expires")).toBe("3600");
    expect(u.searchParams.get("X-Goog-SignedHeaders")).toBe("host");
    expect(u.searchParams.get("X-Goog-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(part!.url).not.toContain(FAKE_GCS_TOKEN);
    // What was signed: the V4 string to sign over the canonical GET of exactly that object.
    expect(identity.signed).toHaveLength(1);
    expect(identity.signed[0]!.split("\n").slice(0, 3)).toEqual([
      "GOOG4-RSA-SHA256",
      "20261127T120000Z",
      "20261127/auto/storage/goog4_request",
    ]);
  });

  it("a read link lives 7 days at most", async () => {
    const env = { bucket: BUCKET, identity: fakeGcsIdentity() };
    const key = keyFor(randomUUID());
    for (const ttl of [0, -1, 1.5, 7 * 24 * 3600 + 1])
      expect(await outcome(signedGcsGetUrl(env, key, ttl))).toMatch(/signed_url_ttl_out_of_range/);
    expect(await outcome(signedGcsGetUrl(env, key, 7 * 24 * 3600))).toBe("ok");
  });
});

describe("the runtime identity (metadata server, IAM signBlob): keyless", () => {
  it("asks the metadata server with its header, keeps the token until a minute before expiry, signs through IAM", async () => {
    const calls: { url: string; flavor: string | null; body: string }[] = [];
    let now = 0;
    const f: FetchLike = async (url, init) => {
      calls.push({
        url,
        flavor: new Headers(init?.headers).get("metadata-flavor"),
        body: typeof init?.body === "string" ? init.body : "",
      });
      if (url.endsWith("/token"))
        return new Response(
          JSON.stringify({ access_token: `tok-${calls.length}`, expires_in: 3600 }),
        );
      if (url.endsWith("/email")) return new Response("svc@proj.iam.gserviceaccount.com\n");
      if (url.includes(":signBlob"))
        return new Response(
          JSON.stringify({ signedBlob: Buffer.from([1, 2, 255]).toString("base64") }),
        );
      return new Response("{}", { status: 404 });
    };
    const id = metadataIdentity(f, () => now);
    const t1 = await id.accessToken();
    expect(await id.accessToken()).toBe(t1);
    now = (3600 - 59) * 1000;
    expect(await id.accessToken()).not.toBe(t1);
    expect(await id.email()).toBe("svc@proj.iam.gserviceaccount.com");
    expect([...(await id.signBlob(new TextEncoder().encode("x")))]).toEqual([1, 2, 255]);
    const metadataCalls = calls.filter((c) => c.url.startsWith("http://metadata.google.internal/"));
    expect(metadataCalls.length).toBeGreaterThan(0);
    for (const m of metadataCalls) expect(m.flavor).toBe("Google");
    const sign = calls.find((c) => c.url.includes(":signBlob"))!;
    expect(sign.url).toBe(
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/svc%40proj.iam.gserviceaccount.com:signBlob",
    );
    expect(JSON.parse(sign.body)).toEqual({ payload: "eA==" });
  });

  it("no metadata server (not on GCP): a GcsError, never a guess", async () => {
    const id = metadataIdentity(async () => new Response("", { status: 404 }));
    expect(await outcome(id.accessToken())).toMatch(/metadata_token/);
    expect(await outcome(id.email())).toMatch(/metadata_email/);
  });
});
