// Academorix file contract:
// Purpose: proves the Doha video store: refuses until it may run and outside me-central1, starts one pinned resumable session per raw/ object, keeps academies apart, signs short reads keylessly, signs create-only derived/ writes that can never reach raw/, reads outputs bounded and deletes on erasure, against an in-memory GCS.
// Boundary: no network, no real bucket, no real token; pure (no Encore runtime), so plain vitest runs it.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  FAKE_GCS_EMAIL,
  FAKE_GCS_TOKEN,
  FakeGcs,
  fakeGcsIdentity,
} from "../../../__tests__/fake-gcs";
import {
  checkGcsVideoBuckets,
  checkVideoKey,
  derivedJobPrefix,
  derivedObjectKey,
  GCS_CHUNK_BYTES,
  GCS_SESSION_TTL_S,
  GcsError,
  GcsResumableVideoStorage,
  isDerivedKey,
  metadataIdentity,
  rawObjectKey,
  readGcsObject,
  signedGcsGetUrl,
  signedGcsPutUrl,
  uploadOrigin,
  VIDEO_GCS_LOCATION,
  type FetchLike,
  type GcsVideoSource,
} from "../functions/gcs-video.function";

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
/** Where the store keeps a video's bytes: its academy key under raw/. */
const raw = (key: string) => `raw/${key}`;

/** The value, or the test fails here (no non-null assertion). */
function must<T>(v: T | null | undefined, what = "a value"): T {
  if (v === null || v === undefined) throw new Error(`test: expected ${what}`);
  return v;
}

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
    // The original lands under raw/, never at the bare key or under derived/.
    expect(q.get("name")).toBe(raw(key));
    expect(q.get("ifGenerationMatch")).toBe("0");
    expect(start.headers["x-upload-content-length"]).toBe(String(size));
    expect(start.headers["x-upload-content-type"]).toBe("video/mp4");
    expect(start.headers["origin"]).toBe("https://oryx.academorix.com");
    expect(start.headers["authorization"]).toBe(`Bearer ${FAKE_GCS_TOKEN}`);
    const [session] = [...gcs.sessions.values()];
    expect(session).toMatchObject({ name: raw(key), size, mime: "video/mp4" });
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
    expect(gcs.objects.has(raw(key))).toBe(true);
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
    gcs.objects.set(raw(key), { size: 99, contentType: "video/mp4" });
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
      // The bucket's own prefixes are never an academy key: the store adds raw/ itself.
      `raw/${mine}/video/${randomUUID()}`,
      `derived/${mine}/video/${randomUUID()}`,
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
    const aKeys = [
      ...[keyFor(a), keyFor(a), keyFor(a), keyFor(a, "skills")].map(raw),
      // The layout before phase B (a bare academy key) is swept too.
      keyFor(a, "skills"),
      // What the Doha jobs made: a blurred copy and an output of another attempt.
      derivedObjectKey(a, randomUUID(), 1, "blurred.mp4"),
      derivedObjectKey(a, randomUUID(), 2, "result.json"),
    ];
    const bKeys = [
      raw(keyFor(b)),
      keyFor(b, "skills"),
      derivedObjectKey(b, randomUUID(), 1, "result.json"),
    ];
    for (const k of [...aKeys, ...bKeys]) gcs.objects.set(k, { size: 1, contentType: "video/mp4" });
    // Something else under the academy's prefix is not the video store's to remove.
    gcs.objects.set(`${a}/exports/report.pdf`, { size: 1, contentType: "application/pdf" });
    expect(await s.countTenantObjects(a)).toBe(7);
    expect(await s.removeTenantObjects(a)).toBe(7);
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
    const legacy = keyFor(tenant);
    gcs.objects.set(raw(key), { size: 10, contentType: "video/mp4" });
    gcs.objects.set(legacy, { size: 10, contentType: "video/mp4" });
    gcs.objects.set(raw(keyFor(tenant, "skills")), { size: 10, contentType: "video/mp4" });
    const closed = storeOver(gcs, { privacySigned: false });
    await closed.remove(key);
    expect(gcs.objects.has(raw(key))).toBe(false);
    // An object at the bare key (before phase B) is still removed by its file's deletion.
    await closed.remove(legacy);
    expect(gcs.objects.has(legacy)).toBe(false);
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
    // The Doha CPU job reads the original: its raw/ object.
    expect(decodeURIComponent(u.pathname)).toBe(`/${BUCKET}/raw/${key}`);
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

describe("derived/: the blurred copy and job outputs, written only by create-only signed PUTs", () => {
  const t = randomUUID();
  const job = randomUUID();

  it("keys: derived/<tenant>/<job>/<attempt>/<name>, names and attempts checked, never raw/", () => {
    expect(derivedObjectKey(t, job, 1, "result.json")).toBe(`derived/${t}/${job}/1/result.json`);
    expect(derivedJobPrefix(t, job)).toBe(`derived/${t}/${job}/`);
    expect(isDerivedKey(derivedObjectKey(t, job, 100, "blurred.mp4"))).toBe(true);
    expect(isDerivedKey(derivedObjectKey(t, job, 3, "hlc_AbCdEfGh12.mp4"))).toBe(true);
    for (const attempt of [0, -1, 101, 1.5])
      expect(() => derivedObjectKey(t, job, attempt, "result.json")).toThrow(/attempt/);
    for (const name of ["", "../result.json", "result.json/x", "raw.mp4", "a.mp4", "blurred.mov"])
      expect(() => derivedObjectKey(t, job, 1, name)).toThrow(/not a job output name/);
    const badPairs: [string, string][] = [
      ["", job],
      [t, ""],
      ["x", job],
      [t, `${job}/1`],
    ];
    for (const [a, b] of badPairs) expect(() => derivedJobPrefix(a, b)).toThrow(/uuids/);
    const k = keyFor(t);
    expect(rawObjectKey(k)).toBe(`raw/${k}`);
    for (const bad of [
      rawObjectKey(k),
      k,
      `derived/${t}/${job}/1/../../raw/x`,
      `derived/${t}/${job}/1/result.json/`,
    ])
      expect(isDerivedKey(bad)).toBe(false);
  });

  it("a PUT URL signs the content type and the create-only precondition, and a raw/ key is refused before signing", async () => {
    const identity = fakeGcsIdentity();
    const env = { bucket: BUCKET, identity, now: () => new Date("2026-11-28T10:00:00Z") };
    const key = derivedObjectKey(t, job, 1, "result.json");
    const put = await signedGcsPutUrl(env, key, "application/json", 900);
    expect(put.headers).toEqual({
      "content-type": "application/json",
      "x-goog-if-generation-match": "0",
    });
    const u = new URL(put.url);
    expect(decodeURIComponent(u.pathname)).toBe(`/${BUCKET}/${key}`);
    expect(u.searchParams.get("X-Goog-SignedHeaders")).toBe(
      "content-type;host;x-goog-if-generation-match",
    );
    expect(u.searchParams.get("X-Goog-Expires")).toBe("900");
    expect(put.url).not.toContain(FAKE_GCS_TOKEN);
    expect(identity.signed).toHaveLength(1);
    for (const bad of [
      rawObjectKey(keyFor(t)),
      keyFor(t),
      `${t}/video-jobs/${job}/result.json`,
      "",
    ])
      expect(await outcome(signedGcsPutUrl(env, bad, "application/json", 900))).toMatch(
        /only a derived\/ job output/,
      );
    expect(await outcome(signedGcsPutUrl(env, key, "application/json; x=1", 900))).toMatch(
      /plain content type/,
    );
    // Nothing more was signed for the refused keys.
    expect(identity.signed).toHaveLength(1);
  });

  it("the writer can create its object once, with the signed headers only; a second write, another type or a late write is refused", async () => {
    const gcs = new FakeGcs(BUCKET);
    const now = new Date("2026-11-28T10:00:00Z");
    const s = storeOver(gcs, { now: () => now });
    const [first] = await s.jobOutputPutUrls(
      t,
      job,
      2,
      [{ name: "result.json", contentType: "application/json" }],
      900,
    );
    const out = must(first, "the result link");
    const bytes = new TextEncoder().encode('{"ok":true}');
    // Without the precondition header, or with another content type: the signature fails.
    expect(gcs.put(out.url, { "content-type": "application/json" }, bytes, now)).toBe(403);
    expect(gcs.put(out.url, { ...out.headers, "content-type": "text/plain" }, bytes, now)).toBe(
      403,
    );
    // After the URL's 15 minutes: refused.
    expect(gcs.put(out.url, out.headers, bytes, new Date(now.getTime() + 901_000))).toBe(400);
    expect(gcs.put(out.url, out.headers, bytes, now)).toBe(200);
    expect(gcs.objects.get(`derived/${t}/${job}/2/result.json`)?.contentType).toBe(
      "application/json",
    );
    // Create-only: the same URL can never overwrite what is there.
    expect(gcs.put(out.url, out.headers, new TextEncoder().encode("{}"), now)).toBe(412);
    expect(await s.readJobOutput(t, job, 2, "result.json", 1024)).toEqual(Buffer.from(bytes));
    // Another attempt's output is another object.
    expect(await s.readJobOutput(t, job, 1, "result.json", 1024)).toBeNull();
  });

  it("outputs are gated like reads: no PUT URL before the store may run", async () => {
    const gcs = new FakeGcs(BUCKET);
    const closed = storeOver(gcs, { privacySigned: false });
    expect(
      await outcome(
        closed.jobOutputPutUrls(
          t,
          job,
          1,
          [{ name: "result.json", contentType: "application/json" }],
          900,
        ),
      ),
    ).toBe("refused");
    expect(await outcome(closed.derivedReadUrl(t, job, 1, "blurred.mp4", 900))).toBe("refused");
    expect(gcs.calls).toEqual([]);
  });

  it("a bounded read refuses an object larger than the cap without downloading it", async () => {
    const gcs = new FakeGcs(BUCKET);
    const env = { bucket: BUCKET, identity: fakeGcsIdentity(), fetch: gcs.fetch };
    const key = derivedObjectKey(t, job, 1, "result.json");
    gcs.objects.set(key, { size: 11, contentType: "application/json", bytes: new Uint8Array(11) });
    expect(await outcome(readGcsObject(env, key, 10))).toMatch(/object_too_large/);
    expect(gcs.calls.some((c) => c.url.includes("alt=media"))).toBe(false);
    expect((await readGcsObject(env, key, 11))?.length).toBe(11);
    expect(await readGcsObject(env, derivedObjectKey(t, job, 1, "blurred.mp4"), 10)).toBeNull();
  });

  it("the GPU job's read: one signed GET of the blurred derived/ object, only when it is there", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    expect(await s.derivedReadUrl(t, job, 1, "blurred.mp4", 900)).toBeNull();
    gcs.objects.set(`derived/${t}/${job}/1/blurred.mp4`, { size: 42, contentType: "video/mp4" });
    const part = await s.derivedReadUrl(t, job, 1, "blurred.mp4", 900);
    expect(part?.sizeBytes).toBe(42);
    const path = decodeURIComponent(new URL(must(part, "the read link").url).pathname);
    expect(path).toBe(`/${BUCKET}/derived/${t}/${job}/1/blurred.mp4`);
    expect(path.split("/")).not.toContain("raw");
  });

  it("a job's outputs go, every attempt, but a kept name (a live blurred copy); deletion works with the switch off", async () => {
    const gcs = new FakeGcs(BUCKET);
    const other = randomUUID();
    for (const k of [
      derivedObjectKey(t, job, 1, "result.json"),
      derivedObjectKey(t, job, 1, "blurred.mp4"),
      derivedObjectKey(t, job, 2, "result.json"),
      derivedObjectKey(t, other, 1, "result.json"),
    ])
      gcs.objects.set(k, { size: 1, contentType: "application/json" });
    const closed = storeOver(gcs, { privacySigned: false });
    expect(await closed.removeJobOutputs(t, job, ["blurred.mp4"])).toBe(2);
    expect([...gcs.objects.keys()].sort()).toEqual(
      [
        derivedObjectKey(t, job, 1, "blurred.mp4"),
        derivedObjectKey(t, other, 1, "result.json"),
      ].sort(),
    );
    expect(await closed.removeJobOutputs(t, job)).toBe(1);
    expect(await closed.removeJobOutputs(t, job)).toBe(0);
  });
});

describe("server-side copies (a session's recording filed as its match video, ACA-2831)", () => {
  async function* bytesOf(...parts: Uint8Array[]): AsyncGenerator<Uint8Array> {
    for (const p of parts) yield p;
  }
  const filled = (n: number, v: number) => new Uint8Array(n).fill(v);

  it("writes one raw/ object through an open-size, create-only session, chunk by chunk", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const t = randomUUID();
    const key = keyFor(t);
    // Over one chunk: one 32 MiB chunk with an unknown total, then the rest with the total.
    const big = filled(GCS_CHUNK_BYTES + 1000, 7);
    const out = await s.writeObject(
      { objectKey: key, mime: "video/mp4", tenantId: `ten:${t}` },
      bytesOf(big.subarray(0, 5), big.subarray(5)),
      GCS_CHUNK_BYTES * 4,
    );
    expect(out).toEqual({ sizeBytes: GCS_CHUNK_BYTES + 1000 });
    const stored = must(gcs.objects.get(raw(key)), "the copy");
    expect(stored.size).toBe(GCS_CHUNK_BYTES + 1000);
    expect(stored.contentType).toBe("video/mp4");
    const start = must(
      gcs.calls.find((c) => c.method === "POST"),
      "the session start",
    );
    expect(start.url).toContain("ifGenerationMatch=0");
    expect(start.headers["x-upload-content-length"]).toBeUndefined();
    const ranges = gcs.calls
      .filter((c) => c.method === "PUT")
      .map((c) => c.headers["content-range"]);
    expect(ranges).toEqual([
      `bytes 0-${GCS_CHUNK_BYTES - 1}/*`,
      `bytes ${GCS_CHUNK_BYTES}-${GCS_CHUNK_BYTES + 999}/${GCS_CHUNK_BYTES + 1000}`,
    ]);
  });

  it("reads a stored original back as it comes, through the runtime identity", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const key = keyFor(randomUUID());
    gcs.objects.set(raw(key), {
      size: 3,
      contentType: "video/mp4",
      bytes: new Uint8Array([1, 2, 3]),
    });
    const parts: number[] = [];
    for await (const p of await s.readObject(key)) parts.push(...p);
    expect(parts).toEqual([1, 2, 3]);
    expect(gcs.calls.at(-1)?.url).toContain("alt=media");
  });

  it("a copy over its limit, or with no bytes, is cancelled: nothing is created", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const t = randomUUID();
    const tooBig = keyFor(t);
    await expect(
      s.writeObject(
        { objectKey: tooBig, mime: "video/mp4", tenantId: `ten:${t}` },
        bytesOf(filled(10, 1), filled(10, 2)),
        15,
      ),
    ).rejects.toMatchObject({ reason: "object_too_large" });
    const empty = keyFor(t);
    await expect(
      s.writeObject({ objectKey: empty, mime: "video/mp4", tenantId: `ten:${t}` }, bytesOf(), 15),
    ).rejects.toMatchObject({ reason: "object_empty" });
    expect(gcs.objects.size).toBe(0);
    expect(gcs.sessions.size).toBe(0);
  });

  it("never overwrites: a key that already holds a video is refused before any session", async () => {
    const gcs = new FakeGcs(BUCKET);
    const s = storeOver(gcs);
    const t = randomUUID();
    const key = keyFor(t);
    gcs.objects.set(raw(key), { size: 1, contentType: "video/mp4" });
    expect(
      await outcome(
        s.writeObject(
          { objectKey: key, mime: "video/mp4", tenantId: `ten:${t}` },
          bytesOf(filled(1, 1)),
          10,
        ),
      ),
    ).toMatch(/already stored/);
    expect(gcs.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("is gated like a read: refused until the store may run, and another academy's key never reaches GCS", async () => {
    const gcs = new FakeGcs(BUCKET);
    const closed = storeOver(gcs, { privacySigned: false });
    const t = randomUUID();
    expect(await outcome(closed.readObject(keyFor(t)))).toBe("refused");
    expect(
      await outcome(
        closed.writeObject(
          { objectKey: keyFor(t), mime: "video/mp4", tenantId: `ten:${t}` },
          bytesOf(),
          10,
        ),
      ),
    ).toBe("refused");
    expect(gcs.calls).toEqual([]);
    const open = storeOver(gcs);
    expect(
      await outcome(
        open.writeObject(
          { objectKey: keyFor(randomUUID()), mime: "video/mp4", tenantId: `ten:${t}` },
          bytesOf(filled(1, 1)),
          10,
        ),
      ),
    ).toMatch(/^error/);
    expect(gcs.objects.size).toBe(0);
  });
});
