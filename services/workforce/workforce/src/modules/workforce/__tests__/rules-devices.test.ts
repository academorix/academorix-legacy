import { describe, expect, it } from "vitest";

import {
  cleanDeviceLabel,
  cleanPublicKey,
  fingerprintOf,
  mayDecide,
  mayRevoke,
} from "../functions/rules-devices";

const KEY = "fixture-public-key-material-q1".padEnd(60, "x");

describe("device label and key", () => {
  it("trims a label and refuses empty, long or control-character ones", () => {
    expect(cleanDeviceLabel("  Lina's iPhone ")).toEqual({ ok: true, label: "Lina's iPhone" });
    expect(cleanDeviceLabel("   ")).toEqual({ ok: false });
    expect(cleanDeviceLabel("x".repeat(61))).toEqual({ ok: false });
    expect(cleanDeviceLabel("a\u0000b")).toEqual({ ok: false });
    expect(cleanDeviceLabel(7)).toEqual({ ok: false });
  });

  it("accepts a base64url key of a sensible length only", () => {
    expect(cleanPublicKey(KEY)).toEqual({ ok: true, key: KEY });
    expect(cleanPublicKey("short")).toEqual({ ok: false });
    expect(cleanPublicKey(`${KEY}=`)).toEqual({ ok: false });
    expect(cleanPublicKey(`${KEY}+/`)).toEqual({ ok: false });
    expect(cleanPublicKey("a".repeat(2049))).toEqual({ ok: false });
  });

  it("fingerprints by SHA-256, 16 hex characters, the same every time", () => {
    const f = fingerprintOf(KEY);
    expect(f).toMatch(/^[0-9a-f]{16}$/);
    expect(fingerprintOf(KEY)).toBe(f);
    expect(fingerprintOf(`${KEY}y`)).not.toBe(f);
  });
});

describe("who decides", () => {
  it("never lets a manager decide their own request unless they are the only manager", () => {
    expect(mayDecide({ managerId: "m", requesterId: "s", soleManager: false })).toBe(true);
    expect(mayDecide({ managerId: "m", requesterId: "m", soleManager: false })).toBe(false);
    expect(mayDecide({ managerId: "m", requesterId: "m", soleManager: true })).toBe(true);
  });

  it("lets a manager end any phone and a person only their own", () => {
    expect(mayRevoke({ callerId: "m", ownerId: "s", isManager: true })).toBe(true);
    expect(mayRevoke({ callerId: "s", ownerId: "s", isManager: false })).toBe(true);
    expect(mayRevoke({ callerId: "x", ownerId: "s", isManager: false })).toBe(false);
  });
});
