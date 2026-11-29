import { isRecorderCredential, normalisePairingCode } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ancestorsOf,
  cleanDeviceWord,
  cleanName,
  cleanVersion,
  count,
  isDeviceKey,
  isSpaceUnder,
  keyHash,
  newPairingCode,
  newRecorderCredential,
  plausibleInstant,
  watchedSpaceIds,
} from "./recorder-rules";

/* The venue recorder's server-side pure helpers (ACA-2832). No Encore. */

const places = [
  { id: "res_venue", kind: "venue", parentId: null },
  { id: "res_p1", kind: "pitch", parentId: "res_venue" },
  { id: "res_p1n", kind: "pitch", parentId: "res_p1" },
  { id: "res_p1s", kind: "pitch", parentId: "res_p1" },
  { id: "res_pool", kind: "pool", parentId: "res_venue" },
  { id: "res_coach", kind: "coach", parentId: "res_venue" },
  { id: "res_other", kind: "venue", parentId: null },
  { id: "res_court", kind: "court", parentId: "res_other" },
  { id: "res_loop_a", kind: "hall", parentId: "res_loop_b" },
  { id: "res_loop_b", kind: "hall", parentId: "res_loop_a" },
];

describe("secrets", () => {
  it("a fresh code is a valid code; a fresh credential has the credential's shape", () => {
    for (let i = 0; i < 50; i++) expect(normalisePairingCode(newPairingCode())).not.toBeNull();
    const c = newRecorderCredential();
    expect(isRecorderCredential(c)).toBe(true);
    expect(newRecorderCredential()).not.toBe(c);
  });

  it("only a SHA-256 is stored: 64 hex characters, the same for the same secret", () => {
    expect(keyHash("K7M4Q9")).toMatch(/^[0-9a-f]{64}$/);
    expect(keyHash("K7M4Q9")).toBe(keyHash("K7M4Q9"));
    expect(keyHash("K7M4Q9")).not.toBe(keyHash("K7M4Q8"));
  });
});

describe("places", () => {
  it("walks up a tree and stops at a loop", () => {
    expect(ancestorsOf(places, "res_p1n")).toEqual(["res_p1", "res_venue"]);
    expect(ancestorsOf(places, "res_loop_a")).toEqual(["res_loop_b"]);
  });

  it("a camera's space is under its venue; never the venue itself, a coach lane or another venue's space", () => {
    expect(isSpaceUnder(places, "res_venue", "res_p1")).toBe(true);
    expect(isSpaceUnder(places, "res_venue", "res_p1n")).toBe(true);
    expect(isSpaceUnder(places, "res_venue", "res_venue")).toBe(false);
    expect(isSpaceUnder(places, "res_venue", "res_coach")).toBe(false);
    expect(isSpaceUnder(places, "res_venue", "res_court")).toBe(false);
    expect(isSpaceUnder(places, "res_venue", "res_unknown")).toBe(false);
  });

  it("a camera on a pitch sees sessions on the pitch, on its halves and on the whole venue; not the pool", () => {
    const seen = watchedSpaceIds(places, "res_p1");
    expect([...seen].sort()).toEqual(["res_p1", "res_p1n", "res_p1s", "res_venue"]);
    expect(seen.has("res_pool")).toBe(false);
    expect([...watchedSpaceIds(places, "res_p1n")].sort()).toEqual([
      "res_p1",
      "res_p1n",
      "res_venue",
    ]);
  });
});

describe("what the box sends", () => {
  it("names are the academy's words, trimmed, 1 to 60 characters", () => {
    expect(cleanName("  Pitch 1   north ")).toBe("Pitch 1 north");
    expect(cleanName("")).toBeNull();
    expect(cleanName("x".repeat(61))).toBeNull();
    expect(cleanName(7)).toBeNull();
  });

  it("device words drop anything odd and are cut to 60", () => {
    expect(cleanDeviceWord("Acme <script>")).toBe("Acme script");
    expect(cleanDeviceWord("y".repeat(80))).toHaveLength(60);
    expect(cleanDeviceWord("   ")).toBeNull();
  });

  it("device keys and file hashes are 64 lower-case hex characters", () => {
    expect(isDeviceKey("a".repeat(64))).toBe(true);
    expect(isDeviceKey("A".repeat(64))).toBe(false);
    expect(isDeviceKey("a".repeat(63))).toBe(false);
  });

  it("versions and counts never fail a report", () => {
    expect(cleanVersion("1.2.0")).toBe("1.2.0");
    expect(cleanVersion("1.2 beta")).toBeNull();
    expect(count(5)).toBe(5);
    expect(count(-1)).toBe(0);
    expect(count(2.5)).toBe(0);
    expect(count("9")).toBe(0);
    expect(count(500, 100)).toBe(100);
  });

  it("a time from the box must be a real instant near the server's clock", () => {
    const now = Date.parse("2026-11-12T14:00:00Z");
    expect(plausibleInstant("2026-11-12T13:00:00Z", now)).toBe(true);
    expect(plausibleInstant("2026-11-14T14:00:00Z", now)).toBe(false);
    expect(plausibleInstant("2026-09-01T14:00:00Z", now)).toBe(false);
    expect(plausibleInstant("yesterday", now)).toBe(false);
  });
});
