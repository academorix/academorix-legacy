// Academorix file contract:
// Purpose: pins the part uploader (3 GB layout, parallelism, retry, fresh links on expiry, progress never going back, abort, early refusal) and the Doha bucket's sequential resumable-session mode.
// Boundary: fake file and fake put; no network, nothing allocated.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import { VIDEO_MAX_UPLOAD_BYTES } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "#core/errors";
import { isUploadAborted, PutStatusError, type PutBytes } from "#core/platform/files";
import type { VideoAnalysisApi, VideoUploadStart } from "../video";
import {
  checkMatchVideo,
  heldBytes,
  isVideoUploadRefusal,
  uploadMatchVideo,
  uploadMatchVideoParts,
  uploadVideoPartsVia,
  type MatchUploadInput,
  type PutChunk,
  type VideoUploadStatus,
} from "../video-upload";

const MIB = 1024 * 1024;

/** A file that is only a size and a `slice`: nothing is allocated, so 3 GB costs nothing. */
type FakeBlob = Blob & { start: number; end: number };
function fakeFile(size: number, name = "match.mp4", type = "video/mp4") {
  const slice = vi.fn((start = 0, end = size) => ({ size: end - start, start, end }) as FakeBlob);
  return { name, type, size, slice } as unknown as MatchUploadInput["file"] & {
    slice: typeof slice;
  };
}

/** The storage side: which parts it holds, and the links it signs (a `v<n>` tag tells the era). */
function fakeServer(size: number, partSize: number, opts: { expiresAt?: () => string } = {}) {
  const held = new Set<number>();
  const total = Math.ceil(size / partSize);
  let era = 0;
  const requestMatchUpload = vi.fn(
    async (
      _input: Parameters<VideoAnalysisApi["requestMatchUpload"]>[0],
    ): Promise<VideoUploadStart> => {
      era++;
      const parts = [];
      for (let n = 1; n <= total; n++) {
        if (held.has(n)) continue;
        parts.push({
          partNumber: n,
          url: `https://bucket.test/p/${n}?v${era}`,
          sizeBytes: Math.min(partSize, size - (n - 1) * partSize),
        });
      }
      return {
        fileId: "file_1",
        uploadId: "up_1",
        partSize,
        parts,
        expiresAt: opts.expiresAt?.() ?? new Date(Date.now() + 3_600_000).toISOString(),
      } as VideoUploadStart;
    },
  );
  const matchUploaded = vi.fn(
    async (_input: Parameters<VideoAnalysisApi["matchUploaded"]>[0]) => ({ id: "vm_1" }) as never,
  );
  return { held, requestMatchUpload, matchUploaded, era: () => era };
}

const partOf = (url: string) => Number(/\/p\/(\d+)/.exec(url)![1]);
const input = (file: MatchUploadInput["file"], over: Partial<MatchUploadInput> = {}) =>
  ({ id: "vm_1", file, idempotencyKey: "key-1", ...over }) as MatchUploadInput;
const instant = { backoffMs: () => 0, sleep: async () => undefined };

describe("uploadMatchVideo — a 3 GB match", () => {
  it("sends 48 parts of 64 MiB, at most 3 at once, then completes", async () => {
    const size = 3 * 1024 * MIB;
    const server = fakeServer(size, 64 * MIB);
    const file = fakeFile(size);
    let inFlight = 0;
    let peak = 0;
    const sent: number[] = [];
    const put: PutBytes = async (url, body, mime, o) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      expect(mime).toBe("video/mp4");
      const n = partOf(url);
      const b = body as unknown as FakeBlob;
      expect(b.start).toBe((n - 1) * 64 * MIB);
      expect(b.size).toBe(64 * MIB);
      o.onProgress?.(0.5);
      await new Promise((r) => setTimeout(r, 1));
      o.onProgress?.(1);
      inFlight--;
      sent.push(n);
    };
    const fractions: number[] = [];
    const statuses: VideoUploadStatus[] = [];
    await uploadMatchVideo(
      server,
      input(file, { onProgress: (f) => fractions.push(f), onStatus: (s) => statuses.push(s) }),
      { put, ...instant },
    );
    expect(sent).toHaveLength(48);
    expect(new Set(sent).size).toBe(48);
    expect(peak).toBe(3);
    expect(fractions.at(-1)).toBe(1);
    for (let i = 1; i < fractions.length; i++)
      expect(fractions[i]).toBeGreaterThan(fractions[i - 1]!);
    expect(statuses.at(-1)).toMatchObject({ partsDone: 48, partsTotal: 48, retrying: false });
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(1);
    expect(server.matchUploaded).toHaveBeenCalledWith({
      idempotencyKey: "key-1.uploaded",
      id: "vm_1",
    });
  });

  it("slices with Blob.slice only and sends the declared name, type and size", async () => {
    const server = fakeServer(20, 8);
    const file = fakeFile(20);
    await uploadMatchVideoParts(server, input(file), {
      put: async () => undefined,
      ...instant,
    });
    expect(server.requestMatchUpload).toHaveBeenCalledWith({
      idempotencyKey: "key-1",
      id: "vm_1",
      name: "match.mp4",
      mime: "video/mp4",
      sizeBytes: 20,
    });
    expect(file.slice.mock.calls).toEqual(
      expect.arrayContaining([
        [0, 8],
        [8, 16],
        [16, 20],
      ]),
    );
  });
});

describe("retry", () => {
  it("retries a failed part with back-off, then succeeds", async () => {
    const server = fakeServer(30, 10);
    const failures = new Map([[2, 2]]);
    const delays: number[] = [];
    const statuses: VideoUploadStatus[] = [];
    const put: PutBytes = async (url) => {
      const n = partOf(url);
      const left = failures.get(n) ?? 0;
      if (left > 0) {
        failures.set(n, left - 1);
        throw new PutStatusError(503, "unavailable", "busy");
      }
    };
    await uploadMatchVideoParts(
      server,
      input(fakeFile(30), { onStatus: (s) => statuses.push(s) }),
      {
        put,
        backoffMs: (a) => 100 * 2 ** (a - 1),
        sleep: async (ms) => void delays.push(ms),
      },
    );
    expect(delays).toEqual([100, 200]);
    expect(statuses.some((s) => s.retrying)).toBe(true);
    expect(statuses.at(-1)).toMatchObject({ partsDone: 3, retrying: false });
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(1);
  });

  it("treats a network error (no status) as retryable", async () => {
    const server = fakeServer(10, 10);
    let n = 0;
    await uploadMatchVideoParts(server, input(fakeFile(10)), {
      put: async () => {
        if (n++ === 0) throw new ApiError("unavailable", "offline");
      },
      ...instant,
    });
    expect(n).toBe(2);
  });

  it("does not retry a 4xx refusal: it is final", async () => {
    const server = fakeServer(10, 10);
    const put = vi.fn<PutBytes>(async () => {
      throw new PutStatusError(400, "unavailable", "the file doesn't match");
    });
    await expect(
      uploadMatchVideoParts(server, input(fakeFile(10)), { put, ...instant }),
    ).rejects.toMatchObject({
      status: 400,
    });
    expect(put).toHaveBeenCalledTimes(1);
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(1);
  });

  it("surfaces the error after 3 retries, and a later call with the same key resumes", async () => {
    const server = fakeServer(30, 10);
    const sends: number[] = [];
    let broken = true;
    const put: PutBytes = async (url) => {
      const n = partOf(url);
      if (broken && n === 2) throw new PutStatusError(502, "unavailable", "bad gateway");
      sends.push(n);
      server.held.add(n);
    };
    const file = fakeFile(30);
    const first = uploadMatchVideo(server, input(file), { put, concurrency: 1, ...instant });
    await expect(first).rejects.toMatchObject({ status: 502 });
    expect(server.matchUploaded).not.toHaveBeenCalled();
    // part 1 landed, part 2 failed 4 times (1 + 3 retries), part 3 never started
    expect(sends).toEqual([1]);

    broken = false;
    await uploadMatchVideo(server, input(file), { put, concurrency: 1, ...instant });
    // only the missing parts went again, and the key is the same
    expect(sends).toEqual([1, 2, 3]);
    const keys = server.requestMatchUpload.mock.calls.map(
      (c) => (c as unknown as [{ idempotencyKey: string }])[0].idempotencyKey,
    );
    expect(new Set(keys)).toEqual(new Set(["key-1"]));
    expect(server.matchUploaded).toHaveBeenCalledTimes(1);
  });

  it("a resume answered with no parts goes straight to completion", async () => {
    const server = fakeServer(30, 10);
    for (const n of [1, 2, 3]) server.held.add(n);
    const put = vi.fn<PutBytes>();
    const fractions: number[] = [];
    await uploadMatchVideo(server, input(fakeFile(30), { onProgress: (f) => fractions.push(f) }), {
      put,
      ...instant,
    });
    expect(put).not.toHaveBeenCalled();
    expect(fractions.at(-1)).toBe(1);
    expect(server.matchUploaded).toHaveBeenCalledTimes(1);
  });
});

describe("expired links", () => {
  it("a 403 asks for fresh links with the same key and carries on with the missing parts", async () => {
    const server = fakeServer(50, 10);
    const sends = new Map<number, number>();
    const put: PutBytes = async (url) => {
      const n = partOf(url);
      // era-1 links of parts 2 and up have lapsed
      if (url.endsWith("?v1") && n >= 2) throw new PutStatusError(403, "unavailable", "expired");
      sends.set(n, (sends.get(n) ?? 0) + 1);
      server.held.add(n);
    };
    await uploadMatchVideo(server, input(fakeFile(50)), { put, ...instant });
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(2);
    const keys = server.requestMatchUpload.mock.calls.map(
      (c) => (c as unknown as [{ idempotencyKey: string }])[0].idempotencyKey,
    );
    expect(keys).toEqual(["key-1", "key-1"]);
    // every part landed exactly once; part 1 (already held) was not asked for again
    expect([...sends.entries()].sort()).toEqual([1, 2, 3, 4, 5].map((n) => [n, 1]));
    expect(server.matchUploaded).toHaveBeenCalledTimes(1);
  });

  it("the local fake's 404 (link used or lapsed) is treated the same way", async () => {
    const server = fakeServer(20, 10);
    const put: PutBytes = async (url) => {
      if (url.endsWith("?v1")) throw new PutStatusError(404, "unavailable", "link expired");
      server.held.add(partOf(url));
    };
    await uploadMatchVideoParts(server, input(fakeFile(20)), { put, ...instant });
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(2);
  });

  it("a part the fresh answer leaves out is already stored and is not sent again", async () => {
    const server = fakeServer(30, 10);
    const sends: number[] = [];
    const put: PutBytes = async (url) => {
      const n = partOf(url);
      if (url.endsWith("?v1") && n === 1) {
        // the bytes reached the storage but the answer was lost: the link is now spent
        server.held.add(1);
        throw new PutStatusError(403, "unavailable", "used");
      }
      sends.push(n);
      server.held.add(n);
    };
    await uploadMatchVideoParts(server, input(fakeFile(30)), { put, concurrency: 1, ...instant });
    expect(sends.sort()).toEqual([2, 3]);
  });

  it("gives up after 3 fresh-link requests", async () => {
    const server = fakeServer(10, 10);
    const put: PutBytes = async () => {
      throw new PutStatusError(403, "unavailable", "expired");
    };
    await expect(
      uploadMatchVideoParts(server, input(fakeFile(10)), { put, ...instant }),
    ).rejects.toMatchObject({
      status: 403,
    });
    // the first request plus 3 re-signs
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(4);
  });

  it("asks for fresh links before sending when they are about to lapse", async () => {
    const t0 = Date.parse("2026-11-17T10:00:00Z");
    let first = true;
    const server = fakeServer(30, 10, {
      expiresAt: () => {
        const at = first ? t0 + 10_000 : t0 + 3_600_000;
        first = false;
        return new Date(at).toISOString();
      },
    });
    const put = vi.fn<PutBytes>(async (url) => {
      expect(url.endsWith("?v2")).toBe(true);
    });
    await uploadMatchVideoParts(server, input(fakeFile(30)), { put, now: () => t0, ...instant });
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenCalledTimes(3);
  });
});

describe("progress", () => {
  it("never goes backwards, also when a part restarts", async () => {
    const server = fakeServer(20, 10);
    const seen: number[] = [];
    let tries = 0;
    const put: PutBytes = async (url, _b, _m, o) => {
      if (partOf(url) === 1 && tries++ === 0) {
        o.onProgress?.(0.8);
        throw new PutStatusError(503, "unavailable", "busy");
      }
      o.onProgress?.(0.1);
      o.onProgress?.(1);
    };
    await uploadMatchVideoParts(server, input(fakeFile(20), { onProgress: (f) => seen.push(f) }), {
      put,
      concurrency: 1,
      ...instant,
    });
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(seen.at(-1)).toBe(1);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);
  });

  it("starts a resume at what the storage already holds", async () => {
    const server = fakeServer(40, 10);
    server.held.add(1);
    server.held.add(2);
    const seen: number[] = [];
    await uploadMatchVideoParts(server, input(fakeFile(40), { onProgress: (f) => seen.push(f) }), {
      put: async () => undefined,
      ...instant,
    });
    expect(seen[0]).toBe(0.5);
  });
});

describe("abort", () => {
  it("aborts every part in flight and stops", async () => {
    const server = fakeServer(100, 10);
    const ctl = new AbortController();
    const signals: AbortSignal[] = [];
    let started = 0;
    const put: PutBytes = (_url, _b, _m, o) =>
      new Promise<void>((_resolve, reject) => {
        started++;
        signals.push(o.signal!);
        o.signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError")), {
          once: true,
        });
        if (started === 3) queueMicrotask(() => ctl.abort());
      });
    const run = uploadMatchVideo(server, input(fakeFile(100), { signal: ctl.signal }), {
      put,
      ...instant,
    });
    await expect(run).rejects.toSatisfy(isUploadAborted);
    expect(started).toBe(3);
    expect(signals.every((s) => s.aborted)).toBe(true);
    expect(server.matchUploaded).not.toHaveBeenCalled();
  });

  it("does not request anything when already aborted", async () => {
    const server = fakeServer(10, 10);
    const ctl = new AbortController();
    ctl.abort();
    await expect(
      uploadMatchVideoParts(server, input(fakeFile(10), { signal: ctl.signal }), {
        put: async () => undefined,
      }),
    ).rejects.toSatisfy(isUploadAborted);
    expect(server.requestMatchUpload).not.toHaveBeenCalled();
  });

  it("a failing part cancels the others in flight", async () => {
    const server = fakeServer(30, 10);
    const signals: AbortSignal[] = [];
    const put: PutBytes = (url, _b, _m, o) => {
      if (partOf(url) === 1) return Promise.reject(new PutStatusError(400, "unavailable", "no"));
      signals.push(o.signal!);
      return new Promise<void>((_r, reject) =>
        o.signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))),
      );
    };
    await expect(
      uploadMatchVideoParts(server, input(fakeFile(30)), { put, ...instant }),
    ).rejects.toMatchObject({
      status: 400,
    });
    expect(signals.length).toBe(2);
    expect(signals.every((s) => s.aborted)).toBe(true);
  });
});

describe("early refusal", () => {
  it("refuses a file that is not MP4 or MOV before asking the server", async () => {
    const server = fakeServer(10, 10);
    const err = await uploadMatchVideo(
      server,
      input(fakeFile(10, "clip.avi", "video/x-msvideo")),
    ).catch((e) => e);
    expect(isVideoUploadRefusal(err)).toBe(true);
    expect(err).toMatchObject({ reason: "type", code: "invalid_argument" });
    expect(server.requestMatchUpload).not.toHaveBeenCalled();
  });

  it("refuses a file over the limit before asking the server", async () => {
    const server = fakeServer(10, 10);
    const err = await uploadMatchVideo(server, input(fakeFile(VIDEO_MAX_UPLOAD_BYTES + 1))).catch(
      (e) => e,
    );
    expect(err).toMatchObject({ reason: "size" });
    expect(server.requestMatchUpload).not.toHaveBeenCalled();
  });

  it("accepts exactly the limit, QuickTime, and a .mov the browser left untyped", () => {
    expect(
      checkMatchVideo({ name: "a.mp4", type: "video/mp4", size: VIDEO_MAX_UPLOAD_BYTES }),
    ).toBe("video/mp4");
    expect(checkMatchVideo({ name: "a.mov", type: "video/quicktime", size: 1 })).toBe(
      "video/quicktime",
    );
    expect(checkMatchVideo({ name: "A.MOV", type: "", size: 1 })).toBe("video/quicktime");
    expect(() => checkMatchVideo({ name: "a.mkv", type: "", size: 1 })).toThrow(/MP4 or MOV/);
    expect(() => checkMatchVideo({ name: "a.mp4", type: "video/mp4", size: 0 })).toThrow(/empty/);
  });
});

describe("uploadVideoPartsVia — the same engine for a trial session and a skills clip", () => {
  it("renews links through any request function, with the same stored request", async () => {
    const size = 150 * MIB;
    const server = fakeServer(size, 64 * MIB);
    const file = fakeFile(size, "trial.mov", "video/quicktime");
    const calls: string[] = [];
    // The shape a trial or skills endpoint has: a call that replays under the same key.
    const request = () => {
      calls.push("request");
      return server.requestMatchUpload({} as never);
    };
    let first = true;
    const put: PutBytes = async (url, _body, mime) => {
      expect(mime).toBe("video/quicktime");
      if (first && url.endsWith("v1") && partOf(url) === 2) {
        first = false;
        throw new PutStatusError(403, "permission_denied", "expired");
      }
      server.held.add(partOf(url));
    };
    await uploadVideoPartsVia(request, { file }, "video/quicktime", { put, ...instant });
    expect(calls).toEqual(["request", "request"]);
    expect([...server.held].sort()).toEqual([1, 2, 3]);
  });
});

/**
 * The Doha bucket's side: one GCS resumable session per request (a `s<n>` tag tells the era), the
 * bytes it holds per session, and the object once the last byte lands. `persistAtMost` makes a
 * session keep fewer bytes than were sent (GCS may), so the client must carry on from its answer.
 */
function fakeSessions(size: number, chunkBytes: number, opts: { persistAtMost?: number } = {}) {
  const held = new Map<string, number>();
  let stored = false;
  let era = 0;
  const expiresAt = () => new Date(Date.now() + 3_600_000).toISOString();
  const start = async (): Promise<VideoUploadStart> => {
    era++;
    const base = { fileId: "file_1", uploadId: "gcs", partSize: chunkBytes, parts: [] };
    if (stored) return { ...base, expiresAt: expiresAt() } as VideoUploadStart;
    const url = `https://storage.googleapis.com/upload/storage/v1/b/doha/o?upload_id=s${era}`;
    held.set(url, 0);
    return { ...base, resumable: { url, chunkBytes }, expiresAt: expiresAt() } as VideoUploadStart;
  };
  const requestMatchUpload = vi.fn(
    async (_input: Parameters<VideoAnalysisApi["requestMatchUpload"]>[0]) => start(),
  );
  const matchUploaded = vi.fn(
    async (_input: Parameters<VideoAnalysisApi["matchUploaded"]>[0]) => ({ id: "vm_1" }) as never,
  );
  const ranges: string[] = [];
  let inFlight = 0;
  let peak = 0;
  const putChunk = vi.fn<PutChunk>(async (url, body, headers, o) => {
    const have = held.get(url);
    if (have === undefined) return { status: 404, range: null };
    const cr = headers["content-range"]!;
    ranges.push(cr);
    const answer = (n: number) =>
      n === size
        ? { status: 200, range: null }
        : { status: 308, range: n > 0 ? `bytes=0-${n - 1}` : null };
    if (body === null) return answer(have);
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 0));
    inFlight--;
    const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(cr)!;
    const from = Number(m[1]);
    const to = Number(m[2]) + 1;
    expect(Number(m[3])).toBe(size);
    expect(from).toBeLessThanOrEqual(have);
    const b = body as unknown as FakeBlob;
    expect([b.start, b.end]).toEqual([from, to]);
    o.onProgress?.(1);
    const kept = Math.min(to, from + (opts.persistAtMost ?? to - from));
    held.set(url, Math.max(have, kept));
    if (held.get(url) === size) {
      stored = true;
      held.delete(url);
    }
    return answer(stored ? size : held.get(url)!);
  });
  return { requestMatchUpload, matchUploaded, putChunk, ranges, held, start, peak: () => peak };
}

describe("the Doha bucket: one resumable session, in order", () => {
  it("3 GB: 96 chunks of 32 MiB, one at a time, each with its Content-Range, then completes", async () => {
    const size = 3 * 1024 * MIB;
    const chunk = 32 * MIB;
    const server = fakeSessions(size, chunk);
    const put = vi.fn<PutBytes>();
    const statuses: VideoUploadStatus[] = [];
    const fractions: number[] = [];
    await uploadMatchVideo(
      server,
      input(fakeFile(size), {
        onStatus: (s) => statuses.push(s),
        onProgress: (f) => fractions.push(f),
      }),
      { put, putChunk: server.putChunk, ...instant },
    );
    expect(put).not.toHaveBeenCalled();
    expect(server.ranges).toHaveLength(96);
    expect(server.ranges[0]).toBe(`bytes 0-${chunk - 1}/${size}`);
    expect(server.ranges.at(-1)).toBe(`bytes ${95 * chunk}-${size - 1}/${size}`);
    expect(server.peak()).toBe(1);
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(1);
    expect(server.matchUploaded).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toMatchObject({ partsDone: 96, partsTotal: 96, retrying: false });
    expect(fractions.at(-1)).toBe(1);
    expect(fractions.every((f, i) => i === 0 || f >= fractions[i - 1]!)).toBe(true);
  });

  it("a chunk size that is not a multiple of 256 KiB is rounded down to one", async () => {
    const size = 2 * MIB;
    const server = fakeSessions(size, MIB + 1000);
    await uploadMatchVideoParts(server, input(fakeFile(size)), {
      putChunk: server.putChunk,
      ...instant,
    });
    expect(server.ranges).toEqual([
      `bytes 0-${MIB - 1}/${size}`,
      `bytes ${MIB}-${size - 1}/${size}`,
    ]);
  });

  it("carries on from what the session says it holds, not from what was sent", async () => {
    const server = fakeSessions(100, 256 * 1024, { persistAtMost: 40 });
    await uploadMatchVideoParts(server, input(fakeFile(100)), {
      putChunk: server.putChunk,
      ...instant,
    });
    expect(server.ranges).toEqual(["bytes 0-99/100", "bytes 40-99/100", "bytes 80-99/100"]);
  });

  it("a blip: backs off, asks the session where it stands, and goes on from there", async () => {
    const server = fakeSessions(600 * 1024, 256 * 1024);
    let failed = false;
    const delays: number[] = [];
    const putChunk: PutChunk = async (url, body, headers, o) => {
      if (body && !failed && headers["content-range"]!.startsWith("bytes 262144-")) {
        failed = true;
        throw new ApiError("unavailable", "offline");
      }
      return server.putChunk(url, body, headers, o);
    };
    await uploadMatchVideoParts(server, input(fakeFile(600 * 1024)), {
      putChunk,
      backoffMs: (a) => 100 * a,
      sleep: async (ms) => void delays.push(ms),
    });
    expect(delays).toEqual([100]);
    expect(server.ranges).toEqual([
      "bytes 0-262143/614400",
      "bytes */614400",
      "bytes 262144-524287/614400",
      "bytes 524288-614399/614400",
    ]);
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(1);
  });

  it("a 5xx answer is retried; a 4xx refusal is final", async () => {
    const server = fakeSessions(10, 256 * 1024);
    let n = 0;
    await uploadMatchVideoParts(server, input(fakeFile(10)), {
      putChunk: async (url, body, h, o) =>
        body && n++ === 0 ? { status: 503, range: null } : server.putChunk(url, body, h, o),
      ...instant,
    });
    expect(n).toBe(2);
    const refused = fakeSessions(10, 256 * 1024);
    const putChunk = vi.fn<PutChunk>(async () => ({ status: 400, range: null }));
    await expect(
      uploadMatchVideoParts(refused, input(fakeFile(10)), { putChunk, ...instant }),
    ).rejects.toMatchObject({ status: 400 });
    expect(putChunk).toHaveBeenCalledTimes(1);
  });

  it("gives up after the retries and surfaces the error", async () => {
    const server = fakeSessions(10, 256 * 1024);
    const putChunk = vi.fn<PutChunk>(async (_u, body) =>
      body ? { status: 502, range: null } : { status: 308, range: null },
    );
    await expect(
      uploadMatchVideoParts(server, input(fakeFile(10)), { putChunk, retries: 2, ...instant }),
    ).rejects.toMatchObject({ status: 502 });
    // 1 + 2 retries, each retry preceded by a status query.
    expect(putChunk.mock.calls.filter((c) => c[1] !== null)).toHaveLength(3);
    expect(putChunk.mock.calls.filter((c) => c[1] === null)).toHaveLength(2);
  });

  it("a session that is gone asks again with the same key and starts the new session from the beginning", async () => {
    const server = fakeSessions(600 * 1024, 256 * 1024);
    let dropped = false;
    const putChunk: PutChunk = async (url, body, headers, o) => {
      if (!dropped && headers["content-range"]!.startsWith("bytes 262144-")) {
        dropped = true;
        server.held.delete(url);
      }
      return server.putChunk(url, body, headers, o);
    };
    const fractions: number[] = [];
    await uploadMatchVideoParts(
      server,
      input(fakeFile(600 * 1024), { onProgress: (f) => fractions.push(f) }),
      { putChunk, ...instant },
    );
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(2);
    const keys = server.requestMatchUpload.mock.calls.map((c) => c[0].idempotencyKey);
    expect(new Set(keys)).toEqual(new Set(["key-1"]));
    expect(server.ranges.filter((r) => r.startsWith("bytes 0-"))).toHaveLength(2);
    // Progress never goes back, though the new session starts from 0.
    expect(fractions.every((f, i) => i === 0 || f >= fractions[i - 1]!)).toBe(true);
  });

  it("when the server answers no session and no parts on a renewal, the object is complete", async () => {
    const server = fakeSessions(10, 256 * 1024);
    const putChunk: PutChunk = async () => ({ status: 412, range: null });
    let calls = 0;
    const request = async (): Promise<VideoUploadStart> => {
      const up = await server.start();
      if (calls++ === 0) return up;
      const { resumable: _gone, ...done } = up;
      return done;
    };
    await uploadVideoPartsVia(request, input(fakeFile(10)), "video/mp4", { putChunk, ...instant });
    expect(calls).toBe(2);
  });

  it("gives up after 3 new sessions", async () => {
    const server = fakeSessions(10, 256 * 1024);
    const putChunk = vi.fn<PutChunk>(async () => ({ status: 410, range: null }));
    await expect(
      uploadMatchVideoParts(server, input(fakeFile(10)), { putChunk, ...instant }),
    ).rejects.toMatchObject({ status: 410 });
    expect(server.requestMatchUpload).toHaveBeenCalledTimes(4);
  });

  it("abort stops the upload and sends nothing more", async () => {
    const server = fakeSessions(600 * 1024, 256 * 1024);
    const ctl = new AbortController();
    const putChunk: PutChunk = (_url, _b, _h, o) =>
      new Promise((_resolve, reject) => {
        o.signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError")), {
          once: true,
        });
        queueMicrotask(() => ctl.abort());
      });
    await expect(
      uploadMatchVideo(server, input(fakeFile(600 * 1024), { signal: ctl.signal }), {
        putChunk,
        ...instant,
      }),
    ).rejects.toSatisfy(isUploadAborted);
    expect(server.matchUploaded).not.toHaveBeenCalled();
  });

  it("reads the session's Range answer", () => {
    expect(heldBytes("bytes=0-99")).toBe(100);
    expect(heldBytes(" bytes=0-0 ")).toBe(1);
    expect(heldBytes(null)).toBe(0);
    expect(heldBytes("bytes=5-9")).toBe(0);
    expect(heldBytes("garbage")).toBe(0);
  });
});
