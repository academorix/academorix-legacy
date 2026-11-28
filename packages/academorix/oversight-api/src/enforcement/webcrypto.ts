/*
 * The cryptography of a stamp's assertion, in plain WebCrypto (`crypto.subtle`: Node 20+, Workers, the browser).
 * A stamp is signed by the key the phone or browser made when it was bound (P-256): App Attest signs
 * SHA-256(authenticatorData || clientDataHash), a WebAuthn assertion signs authenticatorData || clientDataHash,
 * each with ECDSA over SHA-256. The service stores only the key's public half (SPKI) and its id; this file checks a
 * signature against it and reads the counter out of the authenticator data. No key is ever made or held here.
 */

function subtle(): SubtleCrypto {
  const s = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!s) throw new Error("WebCrypto is not available on this platform.");
  return s;
}

/** The parts of WebAuthn / App Attest authenticator data a stamp needs. */
export interface AuthenticatorData {
  rpIdHash: Uint8Array;
  userPresent: boolean;
  userVerified: boolean;
  /** The signature counter (big-endian, 32 bits). */
  counter: number;
}

/** Reads the first 37 bytes of authenticator data; `null` when there are fewer. */
export function parseAuthenticatorData(bytes: Uint8Array): AuthenticatorData | null {
  if (!(bytes instanceof Uint8Array) || bytes.length < 37) return null;
  const flags = bytes[32]!;
  const counter = ((bytes[33]! << 24) >>> 0) + (bytes[34]! << 16) + (bytes[35]! << 8) + bytes[36]!;
  return {
    rpIdHash: bytes.slice(0, 32),
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0,
    counter,
  };
}

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
};

/** Two byte arrays hold the same bytes, compared in time that does not depend on where they differ. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/**
 * An ECDSA P-256 signature as the 64 bytes WebCrypto reads (r || s). Platforms send DER (App Attest, WebAuthn);
 * a signature that is already 64 bytes is taken as it is. `null` for anything that is not a well-formed signature.
 */
export function ecdsaRawOf(signature: Uint8Array): Uint8Array | null {
  if (signature.length === 64) return signature;
  // SEQUENCE { INTEGER r, INTEGER s }, short-form lengths only (a P-256 signature is at most 72 bytes).
  if (signature.length < 8 || signature[0] !== 0x30 || signature[1] !== signature.length - 2)
    return null;
  const out = new Uint8Array(64);
  let at = 2;
  for (const slot of [0, 32]) {
    if (signature[at] !== 0x02) return null;
    const len = signature[at + 1]!;
    let start = at + 2;
    let n = len;
    if (start + n > signature.length) return null;
    while (n > 32 && signature[start] === 0) {
      start += 1;
      n -= 1;
    }
    if (n > 32 || n === 0) return null;
    out.set(signature.subarray(start, start + n), slot + 32 - n);
    at = at + 2 + len;
  }
  return at === signature.length ? out : null;
}

export interface DeviceAssertion {
  format: "app_attest" | "webauthn";
  /** The bound key's public half, as SPKI bytes. */
  publicKeySpki: Uint8Array;
  authenticatorData: Uint8Array;
  /** SHA-256 of the client data: for a stamp, of `stampAssertionMessage(...)`. */
  clientDataHash: Uint8Array;
  /** DER or raw (r || s). */
  signature: Uint8Array;
}

/**
 * Whether the signature of an assertion verifies against the bound public key. Any malformed part answers
 * `false` (never throws for bad input), so the caller refuses with `assertion_invalid`.
 */
export async function verifyDeviceAssertion(a: DeviceAssertion): Promise<boolean> {
  const raw = ecdsaRawOf(a.signature);
  if (!raw || a.authenticatorData.length < 37 || a.clientDataHash.length !== 32) return false;
  try {
    const key = await subtle().importKey(
      "spki",
      a.publicKeySpki as BufferSource,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const signed = concat(a.authenticatorData, a.clientDataHash);
    const data =
      a.format === "app_attest"
        ? new Uint8Array(await subtle().digest("SHA-256", signed as BufferSource))
        : signed;
    return await subtle().verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      raw as BufferSource,
      data as BufferSource,
    );
  } catch {
    return false;
  }
}

/** SHA-256 of a text's UTF-8 bytes (the client data hash of a stamp message). */
export async function sha256OfText(text: string): Promise<Uint8Array> {
  return new Uint8Array(
    await subtle().digest("SHA-256", new TextEncoder().encode(text) as BufferSource),
  );
}
