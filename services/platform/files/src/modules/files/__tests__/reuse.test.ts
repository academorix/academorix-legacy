import { describe, expect, it } from "vitest";

import {
  isReusable,
  REUSE_WINDOW_MS,
  reuseFingerprint,
  reuseSince,
  sha256Of,
} from "../functions/reuse.function";

const sha = sha256Of(Buffer.from("hello"));
const now = new Date("2026-11-11T12:00:00Z");
const want = { userId: "usr_a", sha256: sha, sizeBytes: 5, mime: "application/pdf" };
const base = {
  uploadedBy: "usr_a",
  sha256: sha,
  sizeBytes: 5,
  mime: "application/pdf",
  status: "clean",
  scannedAt: new Date(now.getTime() - 60_000),
};

describe("upload reuse (M11)", () => {
  it("accepts only a well-formed hex fingerprint", () => {
    expect(reuseFingerprint(sha.toUpperCase())).toBe(sha);
    expect(reuseFingerprint("abc")).toBeNull();
    expect(reuseFingerprint(null)).toBeNull();
    expect(reuseFingerprint(`${sha.slice(0, 63)}z`)).toBeNull();
  });

  it("reuses the caller's own identical clean file inside the window", () => {
    expect(isReusable(base, want, now)).toBe(true);
  });

  it("never reuses someone else's file, another size or type, or an unsettled verdict", () => {
    expect(isReusable({ ...base, uploadedBy: "usr_b" }, want, now)).toBe(false);
    expect(isReusable({ ...base, sizeBytes: 6 }, want, now)).toBe(false);
    expect(isReusable({ ...base, mime: "image/png" }, want, now)).toBe(false);
    for (const status of ["pending", "scanning", "infected", "unscannable"])
      expect(isReusable({ ...base, status }, want, now)).toBe(false);
    expect(isReusable({ ...base, scannedAt: null }, want, now)).toBe(false);
  });

  it("the verdict expires after the window", () => {
    const edge = new Date(now.getTime() - REUSE_WINDOW_MS);
    expect(isReusable({ ...base, scannedAt: edge }, want, now)).toBe(true);
    expect(isReusable({ ...base, scannedAt: new Date(edge.getTime() - 1) }, want, now)).toBe(false);
    expect(reuseSince(now).getTime()).toBe(edge.getTime());
  });
});
