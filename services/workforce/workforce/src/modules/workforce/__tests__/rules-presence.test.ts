import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  PROOF_USE_SECONDS,
  challengeVerdict,
  cleanPurpose,
  cleanSignature,
  cleanSubject,
  clockProofRule,
  parsePublicKey,
  presenceProofOf,
  proofUseVerdict,
  purposeOfClock,
  signText,
  verifySignature,
} from "../functions/rules-presence";

/*
 * ACA-1975, the pure presence-proof rules: the keys the server accepts (P-256 as SPKI or the iOS raw point, RSA 2048+), the
 * signature check in both ECDSA encodings, the signed text carrying everything checked at use, and the two verdicts.
 */

const p256 = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const spki = (k: KeyObject) => k.export({ type: "spki", format: "der" }).toString("base64url");

const TEXT = signText({
  tenantId: "ten_x",
  challengeId: "wpc_x",
  deviceId: "wdv_x",
  purpose: "clock_in",
  subject: null,
  nonce: "n",
  expiresAt: new Date("2026-11-27T10:00:00Z"),
});

describe("keys", () => {
  it("takes P-256 as SPKI and as the raw uncompressed point, and RSA of 2048 bits", () => {
    const ec = p256();
    expect(parsePublicKey(spki(ec.publicKey))).not.toBeNull();
    const jwk = ec.publicKey.export({ format: "jwk" });
    const raw = Buffer.concat([
      Buffer.from([4]),
      Buffer.from(jwk.x!, "base64url"),
      Buffer.from(jwk.y!, "base64url"),
    ]).toString("base64url");
    expect(parsePublicKey(raw)).not.toBeNull();
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
    expect(parsePublicKey(spki(rsa.publicKey))).not.toBeNull();
  });

  it("refuses other curves, short RSA and junk", () => {
    const k1 = generateKeyPairSync("ec", { namedCurve: "secp256k1" });
    expect(parsePublicKey(spki(k1.publicKey))).toBeNull();
    const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 });
    expect(parsePublicKey(spki(rsa.publicKey))).toBeNull();
    expect(parsePublicKey("not-a-key-at-all-not-a-key-at-all-not-a-key")).toBeNull();
    expect(parsePublicKey("has spaces")).toBeNull();
  });
});

describe("signatures", () => {
  it("verifies ECDSA in DER and in raw r||s, and refuses another text or key", () => {
    const ec = p256();
    const key = parsePublicKey(spki(ec.publicKey))!;
    const der = sign("sha256", Buffer.from(TEXT), ec.privateKey);
    const raw = sign("sha256", Buffer.from(TEXT), {
      key: ec.privateKey,
      dsaEncoding: "ieee-p1363",
    });
    expect(verifySignature(key, TEXT, der)).toBe(true);
    expect(verifySignature(key, TEXT, raw)).toBe(true);
    expect(verifySignature(key, `${TEXT}x`, der)).toBe(false);
    const other = parsePublicKey(spki(p256().publicKey))!;
    expect(verifySignature(other, TEXT, der)).toBe(false);
    expect(verifySignature(key, TEXT, Buffer.from("garbage-garbage-garbage"))).toBe(false);
  });

  it("verifies RSA PKCS#1 v1.5 SHA-256", () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const key = parsePublicKey(spki(rsa.publicKey))!;
    expect(verifySignature(key, TEXT, sign("sha256", Buffer.from(TEXT), rsa.privateKey))).toBe(
      true,
    );
  });

  it("puts the academy, phone, purpose and subject inside the signed text", () => {
    const t = signText({
      tenantId: "ten_a",
      challengeId: "wpc_b",
      deviceId: "wdv_c",
      purpose: "inspection_visit",
      subject: "ihs_d",
      nonce: "e",
      expiresAt: new Date("2026-11-27T10:00:00Z"),
    });
    for (const part of [
      "tenant:ten_a",
      "challenge:wpc_b",
      "device:wdv_c",
      "purpose:inspection_visit",
      "subject:ihs_d",
      "nonce:e",
      "expires:2026-11-27T10:00:00.000Z",
    ])
      expect(t).toContain(part);
    expect(TEXT).toContain("subject:-");
  });

  it("accepts base64url signatures of a usable length only", () => {
    expect(cleanSignature("abc")).toBeNull();
    expect(cleanSignature("a+b/".repeat(8))).toBeNull();
    expect(cleanSignature("A".repeat(1025))).toBeNull();
    expect(cleanSignature("A".repeat(64))).toBeInstanceOf(Buffer);
  });
});

describe("words", () => {
  it("maps the clock and cleans purpose and subject", () => {
    expect(purposeOfClock("in")).toBe("clock_in");
    expect(purposeOfClock("out")).toBe("clock_out");
    expect(cleanPurpose("inspection_visit")).toBe("inspection_visit");
    expect(cleanPurpose("lunch")).toBeNull();
    expect(cleanSubject(undefined)).toEqual({ ok: true, subject: null });
    expect(cleanSubject("ihs_123")).toEqual({ ok: true, subject: "ihs_123" });
    expect(cleanSubject("a b")).toEqual({ ok: false });
    expect(cleanSubject("x".repeat(65))).toEqual({ ok: false });
  });

  it("requires a proof only with require; an unknown stored value is optional", () => {
    expect(clockProofRule("require", false)).toBe("required");
    expect(clockProofRule("require", true)).toBe("ok");
    expect(clockProofRule("optional", false)).toBe("ok");
    expect(presenceProofOf("require")).toBe("require");
    expect(presenceProofOf("always")).toBe("optional");
  });
});

describe("verdicts", () => {
  const now = new Date("2026-11-27T10:00:00Z");

  it("a challenge is the caller's, unanswered and unexpired", () => {
    const c = { staffId: "usr_a", expiresAt: new Date(now.getTime() + 1000), usedAt: null };
    expect(challengeVerdict({ challenge: c, callerId: "usr_a", now })).toBe("ok");
    expect(challengeVerdict({ challenge: c, callerId: "usr_b", now })).toBe("not_found");
    expect(challengeVerdict({ challenge: null, callerId: "usr_a", now })).toBe("not_found");
    expect(challengeVerdict({ challenge: { ...c, usedAt: now }, callerId: "usr_a", now })).toBe(
      "used",
    );
    expect(challengeVerdict({ challenge: { ...c, expiresAt: now }, callerId: "usr_a", now })).toBe(
      "expired",
    );
  });

  it("a proof is the caller's own fresh yes for the same purpose and subject, spent once", () => {
    const proof = {
      staffId: "usr_a",
      method: "device" as const,
      verified: true,
      purpose: "clock_in" as const,
      subject: null,
      at: now,
      spentAt: null,
    };
    const base = {
      proof,
      callerId: "usr_a",
      purpose: "clock_in" as const,
      subject: null,
      now,
      acceptManual: false,
    };
    expect(proofUseVerdict(base)).toBe("ok");
    expect(proofUseVerdict({ ...base, callerId: "usr_b" })).toBe("not_found");
    expect(proofUseVerdict({ ...base, proof: { ...proof, staffId: null } })).toBe("not_found");
    expect(proofUseVerdict({ ...base, proof: { ...proof, spentAt: now } })).toBe("used");
    expect(proofUseVerdict({ ...base, purpose: "clock_out" })).toBe("wrong_purpose");
    expect(proofUseVerdict({ ...base, subject: "ihs_1" })).toBe("wrong_purpose");
    expect(
      proofUseVerdict({
        ...base,
        now: new Date(now.getTime() + (PROOF_USE_SECONDS + 1) * 1000),
      }),
    ).toBe("stale");
    expect(proofUseVerdict({ ...base, proof: { ...proof, verified: false } })).toBe("not_verified");
  });

  it("a manual entry is used only by a reader that accepts one", () => {
    const manual = {
      staffId: "usr_a",
      method: "manual" as const,
      verified: false,
      purpose: "inspection_visit" as const,
      subject: "ihs_1",
      at: now,
      spentAt: null,
    };
    const base = {
      proof: manual,
      callerId: "usr_a",
      purpose: "inspection_visit" as const,
      subject: "ihs_1",
      now,
    };
    expect(proofUseVerdict({ ...base, acceptManual: false })).toBe("manual_not_accepted");
    expect(proofUseVerdict({ ...base, acceptManual: true })).toBe("ok");
  });
});
