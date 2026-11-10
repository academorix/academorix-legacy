import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/*
 * Envelope for provider tokens at rest (Footbar, Google, Microsoft): AES-256-GCM, a fresh
 * 96-bit nonce per write, the key id stored beside the ciphertext so keys can rotate.
 *
 * A keyring comes from one application secret whose value (set by a human, never in a file)
 * is `<kid>:<base64 32-byte key>[,<kid>:<key>…]`. The FIRST entry encrypts; every entry
 * decrypts, so a rotation adds a new first key and re-encrypts lazily (on the next token save)
 * before the old one is removed.
 *
 * Local / test only: when the secret is unset, a fixed, obviously non-secret development key
 * (kid `dev`) is used so `encore run` and `encore test` need no secret. Anywhere else an unset
 * secret refuses to encrypt or decrypt.
 */

export interface Sealed {
  keyId: string;
  /** base64(nonce ‖ ciphertext ‖ tag). */
  blob: string;
}

export interface Keyring {
  seal(plaintext: string, aad: string): Sealed;
  open(sealed: Sealed, aad: string): string;
  activeKeyId: string;
}

// SHA-256 of a fixed phrase that names itself as a non-secret local development key.
const DEV_KEY = Buffer.from(
  "f5781939f706bdec656f2352f88847507c46753a4d9f1649510ced0f7218359a",
  "hex",
);

export function parseKeyring(value: string): Map<string, Buffer> {
  const ring = new Map<string, Buffer>();
  for (const part of value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const i = part.indexOf(":");
    if (i <= 0) throw new Error("token keyring: expected <kid>:<base64 key>");
    const kid = part.slice(0, i);
    const key = Buffer.from(part.slice(i + 1), "base64");
    if (!/^[A-Za-z0-9_.-]{1,32}$/.test(kid)) throw new Error("token keyring: bad key id");
    if (key.length !== 32) throw new Error("token keyring: keys are 32 bytes (base64)");
    ring.set(kid, key);
  }
  if (!ring.size) throw new Error("token keyring is empty");
  return ring;
}

export function keyringFrom(opts: {
  value: string | undefined;
  allowDevKey: boolean;
  name: string;
}): Keyring {
  let ring: Map<string, Buffer>;
  if (opts.value) ring = parseKeyring(opts.value);
  else if (opts.allowDevKey) ring = new Map([["dev", DEV_KEY]]);
  else throw new Error(`${opts.name} is not set for this environment`);
  const [activeKeyId, activeKey] = [...ring.entries()][0]!;
  return {
    activeKeyId,
    seal(plaintext, aad) {
      const nonce = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", activeKey, nonce);
      c.setAAD(Buffer.from(aad));
      const body = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
      return {
        keyId: activeKeyId,
        blob: Buffer.concat([nonce, body, c.getAuthTag()]).toString("base64"),
      };
    },
    open(sealed, aad) {
      const key = ring.get(sealed.keyId);
      if (!key) throw new Error(`token keyring: unknown key id ${sealed.keyId}`);
      const raw = Buffer.from(sealed.blob, "base64");
      const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(raw.subarray(raw.length - 16));
      return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString(
        "utf8",
      );
    },
  };
}

/** SHA-256 hex — for storing lookup handles (OAuth state, confirmation tokens) instead of the value. */
export const sha256Hex = (v: string) => createHash("sha256").update(v).digest("hex");

/** Constant-time equality for two strings (length leaks, content doesn't). */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** base64url random token (32 bytes by default). */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

/** RFC 7636 S256 PKCE pair. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}
