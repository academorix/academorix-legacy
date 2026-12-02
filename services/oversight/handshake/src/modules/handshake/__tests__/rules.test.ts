import { describe, expect, it } from "vitest";

import { contactCodeMessage } from "../services/mail";
import {
  CODE_WINDOW_SECONDS,
  contactCodeHashOf,
  handshakeCodeFor,
  handshakeCodeMatches,
  isTokenShape,
  maskEmail,
  newContactCode,
  newPublicToken,
  normaliseCode,
  representativeNameOf,
  tokenHashOf,
  windowOf,
} from "../functions/rules";
import { handshakeKey } from "../services/secret";

/* ACA-859: the pure rules of the handshake. A fixed test key; the real secret is never read. */

const KEY = Buffer.from("test-only-handshake-key", "utf8");
const OTHER_KEY = Buffer.from("another-test-key", "utf8");
const SEED = {
  handshakeId: "6f1c3c1e-0000-4000-8000-000000000001",
  inspectionId: "insp_1",
  nonce: "ab".repeat(16),
};
const W = CODE_WINDOW_SECONDS * 1000;
const T0 = 1_800_000_000_000;

describe("the handshake code", () => {
  it("is 8 digits, the same for the same window, different for another window, key or nonce", () => {
    const w = windowOf(T0);
    const code = handshakeCodeFor(KEY, SEED, w);
    expect(code).toMatch(/^\d{8}$/);
    expect(handshakeCodeFor(KEY, SEED, w)).toBe(code);
    expect(handshakeCodeFor(KEY, SEED, w + 1)).not.toBe(code);
    expect(handshakeCodeFor(OTHER_KEY, SEED, w)).not.toBe(code);
    expect(handshakeCodeFor(KEY, { ...SEED, nonce: "cd".repeat(16) }, w)).not.toBe(code);
    expect(handshakeCodeFor(KEY, { ...SEED, inspectionId: "insp_2" }, w)).not.toBe(code);
  });

  it("matches in its window and the one after (a person reads it as it changes), never later", () => {
    const code = handshakeCodeFor(KEY, SEED, windowOf(T0));
    expect(handshakeCodeMatches(KEY, SEED, code, T0)).toBe(true);
    expect(handshakeCodeMatches(KEY, SEED, code, T0 + W)).toBe(true);
    expect(handshakeCodeMatches(KEY, SEED, code, T0 + 2 * W)).toBe(false);
    expect(handshakeCodeMatches(OTHER_KEY, SEED, code, T0)).toBe(false);
  });

  it("reads spaces, dashes and Arabic-Indic digits; refuses anything that is not 8 digits", () => {
    const code = handshakeCodeFor(KEY, SEED, windowOf(T0));
    const arabic = [...code].map((d) => String.fromCharCode(0x660 + Number(d))).join("");
    expect(handshakeCodeMatches(KEY, SEED, `${code.slice(0, 4)} ${code.slice(4)}`, T0)).toBe(true);
    expect(handshakeCodeMatches(KEY, SEED, `${code.slice(0, 4)}-${code.slice(4)}`, T0)).toBe(true);
    expect(handshakeCodeMatches(KEY, SEED, arabic, T0)).toBe(true);
    expect(handshakeCodeMatches(KEY, SEED, code.slice(1), T0)).toBe(false);
    expect(handshakeCodeMatches(KEY, SEED, "", T0)).toBe(false);
    expect(normaliseCode("١٢ ٣-4")).toBe("1234");
  });
});

describe("tokens and contact codes", () => {
  it("a public token is 256 random bits, kept as SHA-256 only", () => {
    const a = newPublicToken();
    const b = newPublicToken();
    expect(a).not.toBe(b);
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(isTokenShape(a)).toBe(true);
    expect(isTokenShape(`${a}x`)).toBe(false);
    expect(tokenHashOf(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHashOf(a)).not.toContain(a);
  });

  it("a contact code is 6 digits, hashed under the key and bound to its handshake", () => {
    const code = newContactCode();
    expect(code).toMatch(/^\d{6}$/);
    const h = contactCodeHashOf(KEY, SEED.handshakeId, code);
    expect(h).not.toContain(code);
    expect(contactCodeHashOf(KEY, "another", code)).not.toBe(h);
    expect(contactCodeHashOf(OTHER_KEY, SEED.handshakeId, code)).not.toBe(h);
  });
});

describe("inputs and copy", () => {
  it("a representative's name is trimmed, bounded and free of control characters", () => {
    expect(representativeNameOf("  Sara   Ali ")).toBe("Sara Ali");
    expect(representativeNameOf("")).toBeNull();
    expect(representativeNameOf("x".repeat(81))).toBeNull();
    expect(representativeNameOf("a\u0007b")).toBeNull();
    expect(representativeNameOf(7)).toBeNull();
  });

  it("an official sees a contact address masked", () => {
    expect(maskEmail("licensing@academy.example")).toBe("l•••@academy.example");
  });

  it("the code mail carries the code and no link, in en, ar and ru", () => {
    for (const lang of ["en", "ar", "ru"] as const) {
      const m = contactCodeMessage(lang, "123456");
      expect(m.text).toContain("123 456");
      expect(m.html).not.toMatch(/href=/);
      expect(m.subject.length).toBeGreaterThan(5);
    }
    expect(contactCodeMessage("ar", "123456").html).toContain('dir="rtl"');
  });

  it("tests never read the real secret: the test run gets the fixed development key", () => {
    expect(handshakeKey().toString("utf8")).toBe("academorix-local-inspection-handshake-key");
  });
});
