import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/*
 * The emailed sign-in code's check, pure so it can be tested without Encore (ACA-1050, CN-12).
 *
 * The Ops code route (operator-sign-in.ts `redeemOperatorCode`) reads the newest live request row
 * of the address's account made by the asking browser, asks `verifyEmailCode` for a verdict, then
 * does what the verdict says: count a miss on the row, or consume it. This file holds no database,
 * clock or network: the row, the typed code, the browser's verifier and the time are its inputs.
 *
 * The rules, each refused with the same word so the answer says nothing more than "no":
 *   - right code, live row, this browser, tries left → ok (the caller consumes the row);
 *   - no row (unknown address, nobody asked, another browser for the reader above) → invalid;
 *   - the row was asked for by another browser (its challenge is the SHA-256 of a verifier that
 *     browser keeps) → invalid, and no try is counted (the row stays for the asking tab);
 *   - the row was already used or voided, or is past its time, or has no tries left → invalid,
 *     nothing counted;
 *   - wrong code → invalid and one more try on the row; the try that reaches `maxAttempts` voids
 *     the row and answers void.
 * The code is compared in constant time against the row's keyed hash, and the same hashing and
 * comparing happen with or without a row, so the answer's timing says nothing about the address.
 */

/** A SHA-256 in base64url. */
export const sha256 = (v: string) => createHash("sha256").update(v).digest("base64url");

/**
 * The code's hash: an HMAC keyed with `key` (the caller passes the Better Auth secret), over its
 * request id and the code (a code means nothing outside its row). Six digits are only a million
 * values, so a plain or merely salted SHA-256 would give the code back in seconds to anyone who
 * read the table (ACA-1450, ID-D12 follow-ups 13, 108).
 */
export const codeHash = (requestId: string, code: string, key: string) =>
  createHmac("sha256", key)
    .update(`operator-sign-in-code\n${requestId}:${code}`)
    .digest("base64url");

/** Constant-time string equality (`timingSafeEqual`); strings of different lengths are unequal. */
export const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The request row the code is checked against (only hashes: never a code or a token). */
export interface EmailCodeRow {
  id: string;
  /** `codeHash(id, code, key)` of the code that was sent. */
  code_hash: string;
  /** SHA-256 (base64url) of the verifier the asking browser keeps. */
  challenge: string;
  /** Wrong tries so far. */
  attempts: number;
  /** When the row stops working. Absent when the reader kept live rows only. */
  expires_at?: Date | null;
  /** When the row was used or voided. Absent when the reader kept unused rows only. */
  used_at?: Date | null;
}

export type EmailCodeVerdict =
  | { ok: true; requestId: string }
  | {
      ok: false;
      refusal: "invalid" | "void";
      /** The row to count one more wrong try on, or null when nothing is counted. */
      countMissOn: string | null;
    };

/** Pure: whether `code`, typed in the browser holding `verifier`, proves the request `row`. */
export function verifyEmailCode(input: {
  row: EmailCodeRow | null;
  code: string;
  verifier: string;
  now: Date;
  maxAttempts: number;
  /** The key the row's `code_hash` was made with (`codeHash`). */
  key: string;
}): EmailCodeVerdict {
  const { row, maxAttempts, key } = input;
  // The same work with or without a row, so the answer's timing says nothing about the address.
  const expected = row ? row.code_hash : codeHash("none", "000000", key);
  const matches = same(codeHash(row?.id ?? "none", input.code, key), expected);
  const bound = same(sha256(input.verifier), row ? row.challenge : sha256("none"));
  const refuse = { ok: false, refusal: "invalid", countMissOn: null } as const;
  if (!row) return refuse;
  // Bound to the browser that asked: another browser's try is not counted against the asker.
  if (!bound) return refuse;
  // Used (signed in, a newer request, or voided by wrong tries), lapsed, or out of tries.
  if (row.used_at != null) return refuse;
  if (row.expires_at != null && row.expires_at.getTime() <= input.now.getTime()) return refuse;
  if (row.attempts >= maxAttempts) return refuse;
  if (!matches)
    return {
      ok: false,
      refusal: row.attempts + 1 >= maxAttempts ? "void" : "invalid",
      countMissOn: row.id,
    };
  return { ok: true, requestId: row.id };
}
