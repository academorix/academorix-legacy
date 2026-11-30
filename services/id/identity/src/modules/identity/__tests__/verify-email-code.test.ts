import type * as Crypto from "node:crypto";
import { createHash, randomBytes } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { codeHash, same, sha256, verifyEmailCode } from "../functions/verify-email-code.function";

/*
 * The emailed sign-in code's check as a pure rule (ACA-1050, CN-12): right, wrong, expired, reused
 * and other-browser codes, the try count, and the constant-time comparison. No Encore: the wired
 * Ops route is covered by operator-sign-in-code.test.ts.
 */

const calls = vi.hoisted(() => ({ timingSafeEqual: 0 }));
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof Crypto>();
  return {
    ...real,
    timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
      calls.timingSafeEqual += 1;
      return real.timingSafeEqual(a, b);
    },
  };
});

type Row = NonNullable<Parameters<typeof verifyEmailCode>[0]["row"]>;

const MAX = 5;
const now = new Date("2026-11-26T12:00:00Z");
const sha = (v: string) => createHash("sha256").update(v).digest("base64url");
/** A browser: the verifier it keeps and the challenge it sent. */
const browser = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: sha(verifier) };
};
const asker = browser();
const CODE = "482913";
/** A test key (never a real secret): the route passes the Better Auth secret. */
const KEY = "test-only-code-key";
const row = (over: Partial<Row> = {}): Row => {
  const id = over.id ?? "0193f0a0-0000-7000-8000-000000000001";
  return {
    id,
    code_hash: codeHash(id, CODE, KEY),
    challenge: asker.challenge,
    attempts: 0,
    expires_at: new Date(now.getTime() + 10 * 60_000),
    used_at: null,
    ...over,
  };
};
const verify = (r: Row | null, code: string, verifier = asker.verifier, at = now) =>
  verifyEmailCode({ row: r, code, verifier, now: at, maxAttempts: MAX, key: KEY });
const refused = { ok: false, refusal: "invalid", countMissOn: null };

beforeEach(() => {
  calls.timingSafeEqual = 0;
});

describe("verifyEmailCode", () => {
  it("the right code from the asking browser proves the row", () => {
    const r = row();
    expect(verify(r, CODE)).toEqual({ ok: true, requestId: r.id });
  });

  it("a wrong code is refused and counted on the row", () => {
    const r = row();
    expect(verify(r, "000000")).toEqual({ ok: false, refusal: "invalid", countMissOn: r.id });
    // One digit off, a code of another length, an empty code.
    expect(verify(r, "482914")).toMatchObject({ refusal: "invalid", countMissOn: r.id });
    expect(verify(r, "48291")).toMatchObject({ refusal: "invalid", countMissOn: r.id });
    expect(verify(r, "")).toMatchObject({ refusal: "invalid", countMissOn: r.id });
  });

  it("the code of another request does not work on this one (the hash is salted with the row)", () => {
    const other = "0193f0a0-0000-7000-8000-000000000002";
    expect(codeHash(other, CODE, KEY)).not.toBe(codeHash(row().id, CODE, KEY));
    const r = row({ code_hash: codeHash(other, CODE, KEY) });
    expect(verify(r, CODE)).toMatchObject({ ok: false, refusal: "invalid", countMissOn: r.id });
  });

  it("the hash is keyed: a plain or salted SHA-256 of the code, or another key, proves nothing", () => {
    const r = row();
    expect(r.code_hash).not.toBe(sha(`${r.id}:${CODE}`));
    expect(codeHash(r.id, CODE, "another-key")).not.toBe(r.code_hash);
    const plain = row({ code_hash: sha(`${r.id}:${CODE}`) });
    expect(verify(plain, CODE)).toMatchObject({ ok: false, countMissOn: plain.id });
  });

  it("counts the tries: four wrong codes are invalid, the fifth voids the row", () => {
    const answers = [0, 1, 2, 3, 4].map((attempts) => verify(row({ attempts }), "111111"));
    expect(answers.map((a) => (a.ok ? "ok" : a.refusal))).toEqual([
      "invalid",
      "invalid",
      "invalid",
      "invalid",
      "void",
    ]);
    for (const a of answers) expect(a).toMatchObject({ countMissOn: row().id });
  });

  it("a row with no tries left refuses even the right code, and counts nothing more", () => {
    expect(verify(row({ attempts: MAX }), CODE)).toEqual(refused);
    expect(verify(row({ attempts: MAX + 3 }), "111111")).toEqual(refused);
  });

  it("a right code still works on the last try", () => {
    const r = row({ attempts: MAX - 1 });
    expect(verify(r, CODE)).toEqual({ ok: true, requestId: r.id });
  });

  it("an expired code is refused, right or wrong, and nothing is counted", () => {
    const r = row({ expires_at: new Date(now.getTime() - 1_000) });
    expect(verify(r, CODE)).toEqual(refused);
    expect(verify(r, "000000")).toEqual(refused);
    // The last instant is already past: `expires_at` is exclusive.
    expect(verify(row({ expires_at: now }), CODE)).toEqual(refused);
    // One millisecond before it, the code still works.
    const live = row({ expires_at: new Date(now.getTime() + 1) });
    expect(verify(live, CODE)).toEqual({ ok: true, requestId: live.id });
  });

  it("a used code (signed in, voided, or replaced by a newer request) is refused, and nothing is counted", () => {
    const r = row({ used_at: new Date(now.getTime() - 60_000) });
    expect(verify(r, CODE)).toEqual(refused);
    expect(verify(r, "000000")).toEqual(refused);
  });

  it("a row the reader already kept live (no expiry or use fields) is checked on the rest", () => {
    const { expires_at: _e, used_at: _u, ...bare } = row();
    expect(verify(bare, CODE)).toEqual({ ok: true, requestId: bare.id });
    expect(verify(bare, "000000")).toMatchObject({ refusal: "invalid", countMissOn: bare.id });
  });

  it("is bound to the browser that asked: another browser is refused and its try is not counted", () => {
    const thief = browser();
    expect(verify(row(), CODE, thief.verifier)).toEqual(refused);
    expect(verify(row(), "000000", thief.verifier)).toEqual(refused);
    // The challenge itself is not a verifier.
    expect(verify(row(), CODE, asker.challenge)).toEqual(refused);
    expect(verify(row(), CODE, "")).toEqual(refused);
  });

  it("no row (unknown address, nobody asked) is refused the same way", () => {
    expect(verify(null, CODE)).toEqual(refused);
    expect(verify(null, "000000")).toEqual(refused);
  });

  it("compares the code in constant time, and does the same work without a row", () => {
    verify(row(), CODE);
    const withRow = calls.timingSafeEqual;
    // The code compare plus the browser check.
    expect(withRow).toBe(2);
    calls.timingSafeEqual = 0;
    verify(row(), "000000");
    expect(calls.timingSafeEqual).toBe(2);
    calls.timingSafeEqual = 0;
    // Without a row the code and the browser are still hashed and compared.
    verify(null, CODE);
    expect(calls.timingSafeEqual).toBe(2);
  });

  it("same: constant-time equality that answers false for different lengths without throwing", () => {
    calls.timingSafeEqual = 0;
    expect(same("abc", "abc")).toBe(true);
    expect(same("abc", "abd")).toBe(false);
    expect(calls.timingSafeEqual).toBe(2);
    expect(same("abc", "abcd")).toBe(false);
    expect(same("", "")).toBe(true);
  });

  it("sha256 is base64url, the shape the browser sends as its challenge", () => {
    expect(sha256(asker.verifier)).toBe(asker.challenge);
    expect(sha256("x")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
