import { createHash } from "node:crypto";

import { keyringFrom } from "@academorix/backend-kit/token-crypto";
import { describe, expect, it } from "vitest";

import { auditDraftProblem } from "../../audit/functions/audit";
import {
  answerExpiresAt,
  DEVICE_KEY_ASK_AGAIN_MS,
  DEVICE_KEY_ID,
  DEVICE_KEY_PREVIOUS_DAYS,
  DEVICE_KEY_ROTATE_AFTER_DAYS,
  deviceKeyAad,
  isDeviceKeyValue,
  issuedAudit,
  newDeviceKeyId,
  newDeviceKeyValue,
  offeredPrevious,
  openDeviceKey,
  planDeviceKey,
  purgedAudit,
  rotateAtFor,
  rotatedAudit,
  sealDeviceKey,
  stillUsable,
  usableUntil,
} from "../functions/device-key";

/* The rules of an inspector's device key (ACA-860): drawn at random, sealed at rest, rotated, handed. */

const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);
const ringOf = (seed: string, kid = "k1") =>
  keyringFrom({
    value: `${kid}:${createHash("sha256").update(seed).digest("base64")}`,
    allowDevKey: false,
    name: "OversightDeviceKeyEncryptionKey",
  });
const A = "aut_one";
const B = "aut_two";
const X = "usr_x";
const Y = "usr_y";

describe("drawing a key", () => {
  it("is 32 random bytes, base64url, and a new id each time", () => {
    const values = new Set<string>();
    const ids = new Set<string>();
    for (let i = 0; i < 64; i += 1) {
      const v = newDeviceKeyValue();
      expect(isDeviceKeyValue(v)).toBe(true);
      expect(Buffer.from(v, "base64url")).toHaveLength(32);
      values.add(v);
      const id = newDeviceKeyId();
      expect(id).toMatch(DEVICE_KEY_ID);
      ids.add(id);
    }
    expect(values.size).toBe(64);
    expect(ids.size).toBe(64);
  });

  it("refuses anything that is not a 32-byte base64url value", () => {
    expect(isDeviceKeyValue("")).toBe(false);
    expect(isDeviceKeyValue(Buffer.alloc(16).toString("base64url"))).toBe(false);
    expect(isDeviceKeyValue(Buffer.alloc(32).toString("base64"))).toBe(false);
    expect(isDeviceKeyValue(`${Buffer.alloc(32).toString("base64url")}=`)).toBe(false);
  });
});

describe("sealing a key at rest", () => {
  const ring = ringOf("test seal one");
  const keyId = newDeviceKeyId();
  const value = newDeviceKeyValue();

  it("never stores the value in the clear and opens to the same value", () => {
    const sealed = sealDeviceKey(ring, A, X, keyId, value);
    expect(sealed.keyId).toBe("k1");
    expect(sealed.blob).not.toContain(value);
    expect(Buffer.from(sealed.blob, "base64").includes(Buffer.from(value, "base64url"))).toBe(
      false,
    );
    expect(openDeviceKey(ring, A, X, keyId, sealed)).toBe(value);
  });

  it("is bound to the authority, the official and the key id", () => {
    const sealed = sealDeviceKey(ring, A, X, keyId, value);
    expect(() => openDeviceKey(ring, B, X, keyId, sealed)).toThrow();
    expect(() => openDeviceKey(ring, A, Y, keyId, sealed)).toThrow();
    expect(() => openDeviceKey(ring, A, X, newDeviceKeyId(), sealed)).toThrow();
    expect(deviceKeyAad(A, X, keyId)).not.toBe(deviceKeyAad(A, Y, keyId));
  });

  it("will not open under another keyring, or once its sealing key is gone", () => {
    const sealed = sealDeviceKey(ring, A, X, keyId, value);
    expect(() => openDeviceKey(ringOf("another seal"), A, X, keyId, sealed)).toThrow();
    expect(() => openDeviceKey(ringOf("test seal one", "k2"), A, X, keyId, sealed)).toThrow();
  });

  it("a changed blob does not open", () => {
    const sealed = sealDeviceKey(ring, A, X, keyId, value);
    const raw = Buffer.from(sealed.blob, "base64");
    raw[20] = (raw[20] ?? 0) ^ 1;
    expect(() =>
      openDeviceKey(ring, A, X, keyId, { keyId: "k1", blob: raw.toString("base64") }),
    ).toThrow();
  });

  it("refuses to seal a bad id or a value that is not a key", () => {
    expect(() => sealDeviceKey(ring, A, X, "dk_short", value)).toThrow();
    expect(() => sealDeviceKey(ring, A, X, keyId, "not a key")).toThrow();
  });
});

describe("a key's life", () => {
  const issued = at("2026-11-01T08:00:00.000Z");
  const rotateAt = rotateAtFor(issued);

  it("is answered for 30 days and handed as previous for 14 more", () => {
    expect(DEVICE_KEY_ROTATE_AFTER_DAYS).toBe(30);
    expect(DEVICE_KEY_PREVIOUS_DAYS).toBe(14);
    expect(rotateAt.getTime() - issued.getTime()).toBe(30 * DAY);
    expect(usableUntil({ rotateAt }).getTime() - rotateAt.getTime()).toBe(14 * DAY);
    expect(stillUsable({ rotateAt }, new Date(rotateAt.getTime() + 14 * DAY - 1))).toBe(true);
    expect(stillUsable({ rotateAt }, new Date(rotateAt.getTime() + 14 * DAY))).toBe(false);
  });

  it("draws the first key when there is none", () => {
    expect(planDeviceKey(null, null, issued)).toEqual({ kind: "issue", dropPrevious: false });
  });

  it("answers the same key until its rotation", () => {
    const now = new Date(rotateAt.getTime() - 1);
    expect(planDeviceKey({ rotateAt }, null, now)).toEqual({ kind: "answer", dropPrevious: false });
  });

  it("rotates on the first ask at or after its rotation and keeps it as previous while usable", () => {
    expect(planDeviceKey({ rotateAt }, null, rotateAt)).toEqual({
      kind: "rotate",
      keepAsPrevious: true,
    });
    const late = new Date(rotateAt.getTime() + 13 * DAY);
    expect(planDeviceKey({ rotateAt }, null, late)).toEqual({
      kind: "rotate",
      keepAsPrevious: true,
    });
  });

  it("a key asked for only after its last usable day is replaced, not handed as previous", () => {
    const gone = new Date(rotateAt.getTime() + 14 * DAY);
    expect(planDeviceKey({ rotateAt }, null, gone)).toEqual({
      kind: "rotate",
      keepAsPrevious: false,
    });
  });

  it("drops a previous key past its last usable day, keeps one within it", () => {
    const now = at("2026-12-20T08:00:00.000Z");
    const current = { rotateAt: rotateAtFor(at("2026-12-01T08:00:00.000Z")) };
    expect(planDeviceKey(current, { rotateAt }, now)).toEqual({
      kind: "answer",
      dropPrevious: true,
    });
    const soon = at("2026-12-05T08:00:00.000Z");
    expect(planDeviceKey(current, { rotateAt }, soon)).toEqual({
      kind: "answer",
      dropPrevious: false,
    });
    expect(planDeviceKey(null, { rotateAt }, now)).toEqual({ kind: "issue", dropPrevious: true });
  });

  it("offers the previous key only while it is usable", () => {
    const prev = { rotateAt, keyId: "dk-000000000000000000000000" };
    expect(offeredPrevious(prev, rotateAt)).toBe(prev);
    expect(offeredPrevious(prev, new Date(rotateAt.getTime() + 14 * DAY))).toBeNull();
    expect(offeredPrevious(null, rotateAt)).toBeNull();
  });

  it("asks the device to come back within 12 hours, never past the rotation", () => {
    expect(DEVICE_KEY_ASK_AGAIN_MS).toBe(12 * 3_600_000);
    expect(answerExpiresAt(rotateAt, issued).getTime()).toBe(issued.getTime() + 12 * 3_600_000);
    const close = new Date(rotateAt.getTime() - 3_600_000);
    expect(answerExpiresAt(rotateAt, close)).toEqual(rotateAt);
  });
});

describe("audit lines", () => {
  const by = { userId: "usr_inspector1", role: "inspector" };
  const keyId = newDeviceKeyId();

  it("carry the key id and the official, never the key, and pass the line rules", () => {
    const drafts = [
      issuedAudit(by, keyId),
      rotatedAudit(by, newDeviceKeyId(), keyId),
      purgedAudit(3),
    ];
    for (const d of drafts) expect(auditDraftProblem(d)).toBeNull();
    expect(drafts[0]?.what).toEqual({
      key: "oversight.audit.text.device_key_issued",
      params: { key: keyId },
    });
    expect(drafts[1]?.what.key).toBe("oversight.audit.text.device_key_rotated");
    expect(drafts[1]?.what.params["replaced"]).toBe(keyId);
    expect(drafts[2]).toMatchObject({ actor: { kind: "system" }, kind: "system" });
    expect(JSON.stringify(drafts)).not.toMatch(/[A-Za-z0-9_-]{43}/);
  });
});
