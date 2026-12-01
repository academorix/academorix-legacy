// Academorix file contract:
// Purpose: pins the idempotency helpers: a fresh key per intent, and the saved key of a resumable upload that survives a reload and never throws when storage is blocked.
// Boundary: a fake localStorage on globalThis; no network.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import { afterEach, describe, expect, it, vi } from "vitest";

import { newIdempotencyKey, savedIdempotencyKey } from "../idempotency";

const memoryStorage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

afterEach(() => vi.unstubAllGlobals());

describe("newIdempotencyKey", () => {
  it("is different every time", () => {
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });
});

describe("savedIdempotencyKey", () => {
  it("answers the same key for the same name (a reload resumes the upload)", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const first = savedIdempotencyKey("academorix:video-upload:vm_1:100:200");
    expect(savedIdempotencyKey("academorix:video-upload:vm_1:100:200")).toBe(first);
    expect(savedIdempotencyKey("academorix:video-upload:vm_1:100:201")).not.toBe(first);
  });

  it("gives a fresh key every time when there is no storage", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(savedIdempotencyKey("a")).not.toBe(savedIdempotencyKey("a"));
  });

  it("does not throw when reading the storage throws (blocked site data)", () => {
    vi.stubGlobal("localStorage", undefined);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    try {
      expect(typeof savedIdempotencyKey("a")).toBe("string");
    } finally {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("does not throw when writing the storage throws (quota or private window)", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    expect(typeof savedIdempotencyKey("a")).toBe("string");
  });
});
