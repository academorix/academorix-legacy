import { describe, expect, it } from "vitest";

import {
  DEFAULT_SCRYPT_COST,
  PASSWORD_HASH_MAX_INPUT,
  hashPassword,
  isPasswordHash,
  needsRehash,
  verifyPassword,
} from "../password-hash";

// A cheap cost keeps the suite fast; the default is checked once on its own.
const CHEAP = { N: 1024, r: 8, p: 1 };

describe("password hash (scrypt)", () => {
  it("never stores the password: the stored form is scheme, cost, salt and key only", async () => {
    const stored = await hashPassword("open sesame 2026", CHEAP);
    expect(stored).not.toContain("open sesame");
    expect(stored).not.toContain("sesame");
    expect(stored.split("$")).toHaveLength(6);
    expect(stored.startsWith("scrypt$1024$8$1$")).toBe(true);
    expect(isPasswordHash(stored)).toBe(true);
  });

  it("checks the right password and refuses a wrong one", async () => {
    const stored = await hashPassword("Preview-only!", CHEAP);
    expect(await verifyPassword("Preview-only!", stored)).toBe(true);
    expect(await verifyPassword("preview-only!", stored)).toBe(false);
    expect(await verifyPassword("Preview-only! ", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("salts every hash: the same password gives a different stored value", async () => {
    const a = await hashPassword("same password", CHEAP);
    const b = await hashPassword("same password", CHEAP);
    expect(a).not.toBe(b);
    expect(await verifyPassword("same password", a)).toBe(true);
    expect(await verifyPassword("same password", b)).toBe(true);
  });

  it("reads Unicode in one normal form (an Arabic or accented password typed two ways)", async () => {
    const composed = "café-كلمة";
    const decomposed = "café-كلمة";
    const stored = await hashPassword(composed, CHEAP);
    expect(await verifyPassword(decomposed, stored)).toBe(true);
  });

  it("answers no, never throws, for a value it did not write", async () => {
    for (const bad of [
      "",
      "plain text",
      "argon2id$v=19$m=65536$abc$def",
      "scrypt$1000$8$1$c2FsdHNhbHRzYWx0c2FsdA$a2V5",
      "scrypt$1024$8$1$!!$!!",
      "scrypt$1024$8$1$c2FsdA$a2V5",
    ]) {
      expect(isPasswordHash(bad)).toBe(false);
      expect(await verifyPassword("anything", bad)).toBe(false);
    }
  });

  it("refuses to hash an empty or overlong password", async () => {
    await expect(hashPassword("", CHEAP)).rejects.toThrow(/empty/);
    await expect(hashPassword("x".repeat(PASSWORD_HASH_MAX_INPUT + 1), CHEAP)).rejects.toThrow(
      /too long/,
    );
    expect(await verifyPassword("x".repeat(PASSWORD_HASH_MAX_INPUT + 1), "scrypt$1$1$1$a$b")).toBe(
      false,
    );
  });

  it("says when a hash was made with another cost", async () => {
    const cheap = await hashPassword("rehash me", CHEAP);
    expect(needsRehash(cheap, CHEAP)).toBe(false);
    expect(needsRehash(cheap)).toBe(true);
    expect(needsRehash("not a hash")).toBe(true);
  });

  it("hashes and checks with the default cost", async () => {
    const stored = await hashPassword("default cost", DEFAULT_SCRYPT_COST);
    expect(stored.startsWith(`scrypt$${DEFAULT_SCRYPT_COST.N}$8$1$`)).toBe(true);
    expect(await verifyPassword("default cost", stored)).toBe(true);
    expect(needsRehash(stored)).toBe(false);
  });
});
