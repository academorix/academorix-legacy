/**
 * @file return-hold-address-key-rule.ts
 * @description The pure rules of a return hold's address key (ACA-2769 k1, SAFEGUARDING + privacy,
 * CTO 1 Dec 2026): how the key is derived, which derivations a match may use, when a stored key
 * matches, and how long a key lives.
 *
 *   - The key is HMAC-SHA-256 under a key derived with HKDF-SHA-256 from a deployed base secret
 *     (label `academorix/people/guardian-return-address-key/v1`) over the academy's id and the
 *     normalised address, never a plain hash: without the base secret nobody can test an address
 *     against a stored key.
 *   - Each stored key carries its version: a number derived from the base secret itself (HKDF,
 *     its own label), never from input. A match tries the current derivation and every previous
 *     one (a LIST, empty outside a rotation: ACA-2769 k2), and a match under a previous one is
 *     re-keyed to the current one.
 *   - A key lives 12 months after its hold opened (`ADDRESS_KEY_RETENTION_MONTHS`); the daily purge
 *     then clears it and the hold matches no one.
 *
 * Purpose: one place for the derivation and the match decision, testable without Encore.
 * Boundary: pure; the base secrets come from `return-hold-address-key.ts` (read only through
 * `readAppSecret`), never from here.
 * Runtime: any (node:crypto only).
 * Governing contract: Linear ACA-2769; services/academorix/people/AGENTS.md (PII).
 */
import { createHmac, hkdfSync } from "node:crypto";

import { normalizeEmail } from "@academorix/identity";

/** The HKDF label of the address key (the brief's exact text; a new label is a new key space). */
export const ADDRESS_KEY_LABEL = "academorix/people/guardian-return-address-key/v1";

/** The HKDF label of the version number derived from the same base secret. */
export const ADDRESS_KEY_VERSION_LABEL = `${ADDRESS_KEY_LABEL}/version`;

/** How long an address key lives after its hold opened, in months (then the purge clears it). */
export const ADDRESS_KEY_RETENTION_MONTHS = 12;

/**
 * The fixed base of a local run or `encore test` ONLY: obviously not a secret, never used where a
 * deployed environment is (`resolveAddressKeyDerivations` refuses it outside local / test).
 */
export const LOCAL_ADDRESS_KEY_BASE = "academorix-local-guardian-return-address-key-not-a-secret";

/** One derivation of the address key: the HMAC key and the version stored next to its keys. */
export interface AddressKeyDerivation {
  /** 1..32767, derived from the base secret (never from input); stored as `address_key_version`. */
  version: number;
  /** The 32-byte HMAC key. Never logged, stored or returned. */
  key: Buffer;
}

/** A key of one address under one derivation, as stored on a hold. */
export interface AddressKeyCandidate {
  /** The derivation's version. */
  version: number;
  /** HMAC-SHA-256, lowercase hex (64 characters). */
  key: string;
}

/** What a match needs to know of a stored hold. */
export interface StoredAddressKey {
  /** `address_key`, or null once purged (or never set). */
  addressKey: string | null;
  /** `address_key_version`, or null with no key. */
  addressKeyVersion: number | null;
  /** Whether `address_key_expires_at` is still in the future (the database's clock). */
  live: boolean;
}

/**
 * Derive the HMAC key and its version from a base secret with HKDF-SHA-256 (no salt; the labels
 * separate this key from every other use of the base).
 *
 * @param base - The base secret's value (or the local base); never logged.
 * @returns The derivation.
 * @throws Error when the base is empty.
 */
export function deriveAddressKey(base: string): AddressKeyDerivation {
  if (!base) throw new Error("the address key needs a base secret");
  const key = Buffer.from(hkdfSync("sha256", base, Buffer.alloc(0), ADDRESS_KEY_LABEL, 32));
  const v = Buffer.from(hkdfSync("sha256", base, Buffer.alloc(0), ADDRESS_KEY_VERSION_LABEL, 2));
  return { key, version: (v.readUInt16BE(0) % 32767) + 1 };
}

/**
 * The address key of one address in one academy under one derivation:
 * HMAC-SHA-256(key, `<academy uuid>:<normalised address>`), lowercase hex.
 *
 * @param d - The derivation.
 * @param tenantUuid - The academy's uuid (never a client value).
 * @param email - The address as written anywhere; normalised here.
 * @returns The candidate (version and key).
 */
export function addressKeyWith(
  d: AddressKeyDerivation,
  tenantUuid: string,
  email: string,
): AddressKeyCandidate {
  const key = createHmac("sha256", d.key)
    .update(`${tenantUuid}:${normalizeEmail(email)}`)
    .digest("hex");
  return { version: d.version, key };
}

/** The base secrets as read (through readAppSecret) and where the code runs. */
export interface AddressKeyBases {
  /** The current base secret, or undefined when unset. */
  current: string | undefined;
  /** The bases before a rotation, newest first; empty outside a rotation (none is declared today). */
  previous: readonly string[];
  /** True only under `encore test` or a local run. */
  local: boolean;
}

/**
 * The derivations a key may be made or matched with, current first. Fails closed: with no current
 * base outside local / test it throws, so a deployment never falls back to a known key or a plain
 * hash. Locally the fixed local base is used; a previous base counts only next to a current one,
 * and an empty one, a repeat or the current one again adds nothing.
 *
 * @param b - The bases and the environment.
 * @returns The current derivation first, then one per distinct previous base.
 * @throws Error when the current base is unset outside local / test.
 */
export function resolveAddressKeyDerivations(b: AddressKeyBases): AddressKeyDerivation[] {
  if (!b.current) {
    if (!b.local)
      throw new Error("BetterAuthSecret is not set: the guardian return address key fails closed");
    return [deriveAddressKey(LOCAL_ADDRESS_KEY_BASE)];
  }
  const seen = new Set<string>([b.current]);
  const out = [deriveAddressKey(b.current)];
  for (const p of b.previous) {
    if (!p || seen.has(p)) continue;
    seen.add(p);
    out.push(deriveAddressKey(p));
  }
  return out;
}

/**
 * The keys of one address in one academy under every usable derivation, current first.
 *
 * @param ds - From `resolveAddressKeyDerivations`.
 * @param tenantUuid - The academy's uuid.
 * @param email - The address.
 * @returns One candidate per derivation.
 */
export function addressKeyCandidates(
  ds: readonly AddressKeyDerivation[],
  tenantUuid: string,
  email: string,
): AddressKeyCandidate[] {
  return ds.map((d) => addressKeyWith(d, tenantUuid, email));
}

/**
 * Which candidate a stored key matches: the one with the same version AND the same key, and only
 * while the key is live. Null for a purged, expired or other key. A stored version names a
 * derivation; it is never taken from input, so it can't widen a match.
 *
 * @param h - The stored key.
 * @param candidates - The address's candidates, current first.
 * @returns The matching candidate, or null.
 */
export function matchedAddressKey(
  h: StoredAddressKey,
  candidates: readonly AddressKeyCandidate[],
): AddressKeyCandidate | null {
  if (!h.live || h.addressKey === null || h.addressKeyVersion === null) return null;
  return (
    candidates.find((c) => c.version === h.addressKeyVersion && c.key === h.addressKey) ?? null
  );
}

/**
 * Whether a match should re-key the hold to the current derivation (it matched under another).
 *
 * @param matched - The candidate the hold matched.
 * @param current - The current derivation's candidate (`candidates[0]`).
 * @returns True when the stored key is not the current one.
 */
export function needsRekey(matched: AddressKeyCandidate, current: AddressKeyCandidate): boolean {
  return matched.key !== current.key || matched.version !== current.version;
}
