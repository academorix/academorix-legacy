// Academorix file contract:
// Purpose: pins the Doha face-blur pass's rules: the versioned parameters and their hash (the same one the worker computes), the blur job's spec, the strict blur result, reuse, and the server's refusal of a GPU job without a usable blurred copy of its own file.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { describe, expect, it } from "vitest";

import {
  BLUR_REUSE_MARGIN_MS,
  BLUR_TTL_MS,
  BLUR_VERSION,
  blurExpiry,
  blurParamsSha256,
  blurWorkerSpec,
  canonicalJson,
  CURRENT_BLUR_PARAMS,
  CURRENT_BLUR_PARAMS_SHA256,
  gpuBlurRefusal,
  HELD_SPEC_MISSING,
  HELD_SPEC_WAIT_MS,
  heldSpecOverdue,
  heldSpecRecorded,
  isJsonObject,
  parseBlurResult,
  reusableBlur,
  type BlurFacts,
} from "../functions/blur-rules.function";

/** The hash worker/face_blur.py computes for face-blur-1 (src/worker/__tests__/face_blur_test.py pins the same). */
const FACE_BLUR_1_SHA256 = "58e0e9ed39c94a3530807d2d2d4e6e7ca9cbe801f67ecb9dbfffa2853c92afd4";

const now = new Date("2026-11-28T12:00:00Z");
const FILE = "file_0123456789abcdefghij";
const blur = (over: Partial<BlurFacts> = {}): BlurFacts => ({
  status: "succeeded",
  fileId: FILE,
  blurVersion: BLUR_VERSION,
  paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
  jobId: "vjb_0123456789abcdefghij",
  jobAttempt: 1,
  expiresAt: new Date(now.getTime() + 3600_000),
  deletedAt: null,
  ...over,
});

describe("blur parameters are versioned and hashed the same way as the worker", () => {
  it("face-blur-1: head area, low score floor, audio dropped; its hash is pinned", () => {
    expect(BLUR_VERSION).toBe("face-blur-1");
    expect(CURRENT_BLUR_PARAMS).toMatchObject({ mode: "head", audio: "drop" });
    expect(canonicalJson(CURRENT_BLUR_PARAMS)).toBe(
      '{"audio":"drop","blockPx":12,"headShare":0.32,"holdMs":400,"minScore":0.2,"mode":"head","padRatio":0.25,"sampleMs":200}',
    );
    expect(CURRENT_BLUR_PARAMS_SHA256).toBe(FACE_BLUR_1_SHA256);
    // Any change to a parameter is another hash: a new version, never a silent edit.
    expect(blurParamsSha256({ ...CURRENT_BLUR_PARAMS, headShare: 0.3 })).not.toBe(
      FACE_BLUR_1_SHA256,
    );
  });

  it("the blur job's spec carries the version, its parameters and their hash, and nothing about a person", () => {
    const spec = blurWorkerSpec();
    expect(spec).toEqual({
      blur: {
        version: BLUR_VERSION,
        params: CURRENT_BLUR_PARAMS,
        paramsSha256: FACE_BLUR_1_SHA256,
      },
    });
    expect(JSON.stringify(spec)).not.toMatch(/athlete|name|url|tenant|file_|raw\//i);
  });

  it("a copy is usable 20 hours, under the bucket's 2-day lifecycle on derived/", () => {
    expect(BLUR_TTL_MS).toBeLessThan(24 * 3600_000);
    expect(blurExpiry(now).getTime() - now.getTime()).toBe(BLUR_TTL_MS);
  });
});

describe("a blur result is strict", () => {
  const started = { version: BLUR_VERSION, paramsSha256: FACE_BLUR_1_SHA256 };
  const ok = {
    schemaVersion: 1,
    blur: {
      version: BLUR_VERSION,
      paramsSha256: FACE_BLUR_1_SHA256,
      sizeBytes: 12345,
      sha256: "a".repeat(64),
      durationMs: 60_000,
      regionsBlurred: 321,
    },
    gpuSeconds: 30,
    runner: "cloudrun",
  };

  it("accepts the counts and hashes the job was started for", () => {
    expect(parseBlurResult(ok, started)).toEqual({
      sizeBytes: 12345,
      sha256: "a".repeat(64),
      durationMs: 60_000,
      regionsBlurred: 321,
    });
  });

  it("refuses another version or hash, an empty copy, a fraction, a bad hash, or any extra field (a box, a frame)", () => {
    const bad: Record<string, unknown>[] = [
      { ...ok, schemaVersion: 2 },
      { ...ok, blur: { ...ok.blur, version: "face-blur-0" } },
      { ...ok, blur: { ...ok.blur, paramsSha256: "b".repeat(64) } },
      { ...ok, blur: { ...ok.blur, sizeBytes: 0 } },
      { ...ok, blur: { ...ok.blur, regionsBlurred: 1.5 } },
      { ...ok, blur: { ...ok.blur, durationMs: -1 } },
      { ...ok, blur: { ...ok.blur, sha256: "XYZ" } },
      { ...ok, blur: { ...ok.blur, boxes: [[0, 0, 10, 10]] } },
      { ...ok, frames: [] },
      { ...ok, blur: null },
      { schemaVersion: 1 },
    ];
    for (const r of bad) expect(parseBlurResult(r, started)).toBeNull();
  });
});

describe("the GPU job refuses to start without a usable blurred copy of its own file", () => {
  it("a succeeded, current, unexpired blur of the same file: no refusal", () => {
    expect(gpuBlurRefusal(blur(), FILE, now)).toBeNull();
  });

  it("every other blur is a refusal, and so is none", () => {
    expect(gpuBlurRefusal(null, FILE, now)).toBe("blur_missing");
    for (const status of ["queued", "running", "failed"])
      expect(gpuBlurRefusal(blur({ status }), FILE, now)).toBe("blur_not_ready");
    expect(gpuBlurRefusal(blur({ jobAttempt: null }), FILE, now)).toBe("blur_not_ready");
    expect(gpuBlurRefusal(blur({ jobId: null }), FILE, now)).toBe("blur_not_ready");
    expect(gpuBlurRefusal(blur(), "file_another0000000000", now)).toBe("blur_other_file");
    expect(gpuBlurRefusal(blur({ blurVersion: "face-blur-0" }), FILE, now)).toBe(
      "blur_version_stale",
    );
    expect(gpuBlurRefusal(blur({ paramsSha256: "c".repeat(64) }), FILE, now)).toBe(
      "blur_version_stale",
    );
    expect(gpuBlurRefusal(blur({ expiresAt: now }), FILE, now)).toBe("blur_expired");
    expect(gpuBlurRefusal(blur({ expiresAt: null }), FILE, now)).toBe("blur_expired");
    expect(gpuBlurRefusal(blur({ deletedAt: now }), FILE, now)).toBe("blur_expired");
  });
});

describe("a new GPU job waits on a blur only while it can still be used", () => {
  it("running or queued of the same file and version: wait on it", () => {
    for (const status of ["queued", "running"])
      expect(reusableBlur(blur({ status, expiresAt: null }), FILE, now)).toBe(true);
  });

  it("succeeded: only while it outlives the GPU job's queue allowance", () => {
    const edge = new Date(now.getTime() + BLUR_REUSE_MARGIN_MS);
    expect(reusableBlur(blur({ expiresAt: edge }), FILE, now)).toBe(false);
    expect(reusableBlur(blur({ expiresAt: new Date(edge.getTime() + 1) }), FILE, now)).toBe(true);
  });

  it("failed, removed, of another file or another version: start a new one", () => {
    const later = new Date(now.getTime() + BLUR_TTL_MS);
    expect(reusableBlur(blur({ status: "failed" }), FILE, now)).toBe(false);
    expect(reusableBlur(blur({ deletedAt: now, expiresAt: later }), FILE, now)).toBe(false);
    expect(reusableBlur(blur({ expiresAt: later }), "file_another0000000000", now)).toBe(false);
    expect(reusableBlur(blur({ expiresAt: later, blurVersion: "x" }), FILE, now)).toBe(false);
  });
});

describe("canonical JSON reads objects through a type guard, never a cast", () => {
  it("sorts keys at every depth and keeps arrays in order", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"x":2,"y":1}]},"b":1}',
    );
    // Code-unit order, as Python's sort_keys: upper case before lower case.
    expect(canonicalJson({ b: 1, B: 2, a: 3 })).toBe('{"B":2,"a":3,"b":1}');
  });

  it("only a plain object is a JSON object", () => {
    expect(isJsonObject({})).toBe(true);
    for (const v of [null, [], "x", 1, true, undefined])
      expect(isJsonObject(v), String(v)).toBe(false);
  });
});

describe("a held GPU job is released only once its spec is stored", () => {
  it("no spec yet: stays held; any stored spec (even an empty object): may be released", () => {
    expect(heldSpecRecorded({ workerSpec: null })).toBe(false);
    expect(heldSpecRecorded({ workerSpec: {} })).toBe(true);
    expect(heldSpecRecorded({ workerSpec: { jobId: "vjb_x", analysisFps: 5 } })).toBe(true);
  });

  it("a spec that never came: failed once the job is older than an hour, never before", () => {
    const at = (msAgo: number) => new Date(now.getTime() - msAgo);
    expect(HELD_SPEC_WAIT_MS).toBe(3_600_000);
    expect(HELD_SPEC_MISSING).toBe("held_spec_missing");
    expect(heldSpecOverdue({ workerSpec: null, createdAt: at(HELD_SPEC_WAIT_MS + 1) }, now)).toBe(
      true,
    );
    expect(heldSpecOverdue({ workerSpec: null, createdAt: at(HELD_SPEC_WAIT_MS) }, now)).toBe(
      false,
    );
    expect(heldSpecOverdue({ workerSpec: null, createdAt: at(60_000) }, now)).toBe(false);
    // A stored spec is never overdue, however old the job.
    expect(heldSpecOverdue({ workerSpec: {}, createdAt: at(86_400_000) }, now)).toBe(false);
  });
});
