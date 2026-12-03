/**
 * @file return-hold-address-key-rule.test.ts
 * @description The pure rules of a return hold's address key (ACA-2769 k1,
 * return-hold-address-key-rule.ts): a keyed HMAC (never a plain hash), stable per input, different
 * per academy and per base secret; a version derived from the base, never from input; fail closed
 * without a base outside local / test; an expired or purged key matches nothing; a rotation still
 * matches under a previous base from the list (and asks for a re-key), and with the previous base
 * gone (the default today: no previous secret is declared, ACA-2769 k2) nothing matches. The
 * database side (expiry, purge, carry, merge) is in guardian-account-deletion.test.ts.
 * Runtime: plain Vitest (no Encore, no database, no real secret).
 */
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  ADDRESS_KEY_LABEL,
  ADDRESS_KEY_RETENTION_MONTHS,
  addressKeyCandidates,
  addressKeyWith,
  deriveAddressKey,
  LOCAL_ADDRESS_KEY_BASE,
  matchedAddressKey,
  needsRekey,
  resolveAddressKeyDerivations,
  type AddressKeyCandidate,
} from "../actions/return-hold-address-key-rule";

const TENANT = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const OTHER_TENANT = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const BASE_A = "base-a-for-tests-only";
const BASE_B = "base-b-for-tests-only";
const EMAIL = "mona.nasser@example.com";

const stored = (c: AddressKeyCandidate, live = true) => ({
  addressKey: c.key,
  addressKeyVersion: c.version,
  live,
});

describe("the key", () => {
  it("is an HMAC, never the plain SHA-256 of the same input", () => {
    const d = deriveAddressKey(BASE_A);
    const k = addressKeyWith(d, TENANT, EMAIL).key;
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).not.toBe(createHash("sha256").update(`${TENANT}:${EMAIL}`).digest("hex"));
    expect(k).not.toBe(createHash("sha256").update(`${TENANT}${EMAIL}`).digest("hex"));
  });

  it("is the same for the same input (the address normalised)", () => {
    const d = deriveAddressKey(BASE_A);
    const k = addressKeyWith(d, TENANT, EMAIL);
    expect(addressKeyWith(deriveAddressKey(BASE_A), TENANT, EMAIL)).toEqual(k);
    expect(addressKeyWith(d, TENANT, "  Mona.Nasser@Example.COM ")).toEqual(k);
  });

  it("differs for another academy, another address and another base", () => {
    const d = deriveAddressKey(BASE_A);
    const k = addressKeyWith(d, TENANT, EMAIL).key;
    expect(addressKeyWith(d, OTHER_TENANT, EMAIL).key).not.toBe(k);
    expect(addressKeyWith(d, TENANT, "sami@example.com").key).not.toBe(k);
    expect(addressKeyWith(deriveAddressKey(BASE_B), TENANT, EMAIL).key).not.toBe(k);
  });

  it("is not a plain HMAC under the base itself (HKDF with the label comes first)", () => {
    const d = deriveAddressKey(BASE_A);
    expect(ADDRESS_KEY_LABEL).toBe("academorix/people/guardian-return-address-key/v1");
    expect(d.key).toHaveLength(32);
    expect(d.key.equals(Buffer.from(BASE_A))).toBe(false);
  });

  it("refuses an empty base", () => {
    expect(() => deriveAddressKey("")).toThrow();
  });

  it("lives 12 months", () => {
    expect(ADDRESS_KEY_RETENTION_MONTHS).toBe(12);
  });
});

describe("the version", () => {
  it("comes from the base: stable, in range, different for another base", () => {
    const a = deriveAddressKey(BASE_A).version;
    expect(deriveAddressKey(BASE_A).version).toBe(a);
    expect(a).toBeGreaterThanOrEqual(1);
    expect(a).toBeLessThanOrEqual(32767);
    expect(deriveAddressKey(BASE_B).version).not.toBe(a);
  });

  it("can't be chosen by the address: every address of one base has the same version", () => {
    const d = deriveAddressKey(BASE_A);
    const versions = ["a@example.com", "b@example.com", EMAIL].map(
      (e) => addressKeyWith(d, TENANT, e).version,
    );
    expect(new Set(versions)).toEqual(new Set([d.version]));
  });

  it("a stored key with a forged version matches nothing", () => {
    const c = addressKeyWith(deriveAddressKey(BASE_A), TENANT, EMAIL);
    const forged = { ...stored(c), addressKeyVersion: (c.version % 32767) + 1 };
    expect(matchedAddressKey(forged, [c])).toBeNull();
  });
});

describe("where the base comes from", () => {
  it("fails closed outside local / test with no current base", () => {
    expect(() =>
      resolveAddressKeyDerivations({ current: undefined, previous: [BASE_A], local: false }),
    ).toThrow(/fails closed/);
    expect(() => resolveAddressKeyDerivations({ current: "", previous: [], local: false })).toThrow(
      /fails closed/,
    );
  });

  it("uses the fixed local base only under local / test", () => {
    const ds = resolveAddressKeyDerivations({
      current: undefined,
      previous: [BASE_A],
      local: true,
    });
    expect(ds).toHaveLength(1);
    expect(ds[0]).toEqual(deriveAddressKey(LOCAL_ADDRESS_KEY_BASE));
  });

  it("uses the deployed base when set, even locally, and the previous one after it", () => {
    const ds = resolveAddressKeyDerivations({ current: BASE_B, previous: [BASE_A], local: false });
    expect(ds.map((d) => d.version)).toEqual([
      deriveAddressKey(BASE_B).version,
      deriveAddressKey(BASE_A).version,
    ]);
    expect(
      resolveAddressKeyDerivations({ current: BASE_B, previous: [], local: true }),
    ).toHaveLength(1);
    expect(
      resolveAddressKeyDerivations({ current: BASE_B, previous: [BASE_B], local: false }),
    ).toHaveLength(1);
  });

  it("takes a LIST of previous bases, newest first; empty, repeated or current ones add nothing", () => {
    const BASE_C = "base-c-for-tests-only";
    const ds = resolveAddressKeyDerivations({
      current: BASE_C,
      previous: ["", BASE_B, BASE_C, BASE_A, BASE_B],
      local: false,
    });
    expect(ds.map((d) => d.version)).toEqual([
      deriveAddressKey(BASE_C).version,
      deriveAddressKey(BASE_B).version,
      deriveAddressKey(BASE_A).version,
    ]);
  });
});

describe("a match", () => {
  const ds = resolveAddressKeyDerivations({ current: BASE_A, previous: [], local: false });
  const [c] = addressKeyCandidates(ds, TENANT, EMAIL);

  it("is the same address, academy and version while the key is live", () => {
    expect(matchedAddressKey(stored(c!), [c!])).toEqual(c);
  });

  it("never an expired key", () => {
    expect(matchedAddressKey(stored(c!, false), [c!])).toBeNull();
  });

  it("never a purged key", () => {
    expect(
      matchedAddressKey({ addressKey: null, addressKeyVersion: null, live: true }, [c!]),
    ).toBeNull();
  });

  it("never another academy's key of the same address", () => {
    const [other] = addressKeyCandidates(ds, OTHER_TENANT, EMAIL);
    expect(matchedAddressKey(stored(other!), [c!])).toBeNull();
  });
});

describe("a rotation", () => {
  const keyedUnderA = addressKeyCandidates(
    resolveAddressKeyDerivations({ current: BASE_A, previous: [], local: false }),
    TENANT,
    EMAIL,
  )[0]!;

  it("still matches while the previous base is readable, and asks for a re-key to the current one", () => {
    const after = addressKeyCandidates(
      resolveAddressKeyDerivations({ current: BASE_B, previous: [BASE_A], local: false }),
      TENANT,
      EMAIL,
    );
    const m = matchedAddressKey(stored(keyedUnderA), after);
    expect(m).toEqual(keyedUnderA);
    expect(needsRekey(m!, after[0]!)).toBe(true);
    expect(after[0]!.version).toBe(deriveAddressKey(BASE_B).version);
    // Once re-keyed, the hold matches under the current base and needs nothing more.
    const rekeyed = matchedAddressKey(stored(after[0]!), after);
    expect(rekeyed).toEqual(after[0]);
    expect(needsRekey(rekeyed!, after[0]!)).toBe(false);
  });

  it("matches nothing once the previous base is gone (the runbook prevents it)", () => {
    const after = addressKeyCandidates(
      resolveAddressKeyDerivations({ current: BASE_B, previous: [], local: false }),
      TENANT,
      EMAIL,
    );
    expect(matchedAddressKey(stored(keyedUnderA), after)).toBeNull();
  });

  it("matches a key two rotations old while its base is still in the list, and re-keys it", () => {
    const BASE_C = "base-c-for-tests-only";
    const after = addressKeyCandidates(
      resolveAddressKeyDerivations({ current: BASE_C, previous: [BASE_B, BASE_A], local: false }),
      TENANT,
      EMAIL,
    );
    const m = matchedAddressKey(stored(keyedUnderA), after);
    expect(m).toEqual(keyedUnderA);
    expect(needsRekey(m!, after[0]!)).toBe(true);
  });
});
