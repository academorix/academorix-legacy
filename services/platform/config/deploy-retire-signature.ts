import { createHash, createPublicKey, verify } from "node:crypto";

/*
 * SSH signatures (OpenSSH `ssh-keygen -Y sign`, PROTOCOL.sshsig) for the roll ledger's retire list (ACA-2851 r4, CTO
 * Idris 29 Nov 2026, FIG-88). Pure: node:crypto only, no Encore import, so every rule is unit-tested.
 *
 * Why SSH signatures: a retire needs two NAMED people, and the deploy path (CI, box 1, the hand deploy) carries one
 * shared deploy token, which names nobody. Each person signs the retire's exact text with their own SSH key (the private
 * key never leaves their machine or hardware key); the server checks both signatures against the public keys in
 * deploy-retire-approvers.ts, a file in the release, changed only by a reviewed commit. No shared secret is in a file,
 * and a token holder alone cannot add a name or a key.
 *
 * Accepted keys: `ssh-ed25519` and the hardware-backed `sk-ssh-ed25519@openssh.com` (a FIDO key; the signature must carry
 * the user-presence flag). Anything else is refused.
 *
 * One key, one identity (r5, CTO Idris 29 Nov 2026): both accepted types carry the same 32-byte Ed25519 public key, and
 * whoever holds its private key can sign in BOTH formats (an sk signature is an Ed25519 signature over bytes software can
 * build, flags included). So a key's identity is its raw key material (`material`, the SHA-256 of those 32 bytes), never
 * its type prefix, its FIDO application, its comment or the name it is listed under. Only the canonical encoding of a
 * point that is not of small order is accepted, so one point has exactly one accepted encoding and `material` cannot be
 * varied by re-encoding the same key.
 */

/** The signature namespace (`ssh-keygen -Y sign -n <namespace>`): a signature made for anything else never verifies. */
export const RETIRE_NAMESPACE = "deploy-retire@academorix.com";

export type SshKeyType = "ssh-ed25519" | "sk-ssh-ed25519@openssh.com";
export const SSH_KEY_TYPES: readonly SshKeyType[] = ["ssh-ed25519", "sk-ssh-ed25519@openssh.com"];

export interface SshPublicKey {
  type: SshKeyType;
  /** The 32-byte Ed25519 public key. */
  raw: Buffer;
  /** The FIDO application of an sk key (`ssh:` by default), else null. */
  application: string | null;
  /** The key's wire form (what the fingerprint and a signature's embedded key are made of). */
  wire: Buffer;
  /** `SHA256:<base64, no padding>`, as `ssh-keygen -l` prints it. */
  fingerprint: string;
  /**
   * `SHA256:<base64, no padding>` of the 32 raw key bytes alone: the same for one key whatever its type prefix,
   * application or comment. Two entries, or a proposer and an approver, with one `material` are one person.
   */
  material: string;
}

const ARMOR_BEGIN = "-----BEGIN SSH SIGNATURE-----";
const ARMOR_END = "-----END SSH SIGNATURE-----";
const MAGIC = Buffer.from("SSHSIG", "ascii");
/** The largest armored signature read (an ed25519 one is about 300 characters). */
export const SIGNATURE_MAX_CHARS = 4_096;
/** The FIDO user-presence flag: the person touched the key. */
const SK_USER_PRESENT = 0x01;

/** Reads SSH wire data strictly: every read past the end answers null. */
class WireReader {
  private at = 0;
  constructor(private readonly buf: Buffer) {}

  string(): Buffer | null {
    const n = this.uint32();
    if (n === null || this.at + n > this.buf.length) return null;
    const out = this.buf.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }

  uint32(): number | null {
    if (this.at + 4 > this.buf.length) return null;
    const n = this.buf.readUInt32BE(this.at);
    this.at += 4;
    return n;
  }

  byte(): number | null {
    if (this.at + 1 > this.buf.length) return null;
    const b = this.buf.readUInt8(this.at);
    this.at += 1;
    return b;
  }

  bytes(n: number): Buffer | null {
    if (this.at + n > this.buf.length) return null;
    const out = this.buf.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }

  done(): boolean {
    return this.at === this.buf.length;
  }
}

/** One SSH `string`: uint32 length, then the bytes. */
export function sshString(b: Buffer | string): Buffer {
  const body = typeof b === "string" ? Buffer.from(b, "utf8") : b;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length, 0);
  return Buffer.concat([len, body]);
}

function isKeyType(v: string): v is SshKeyType {
  return SSH_KEY_TYPES.some((t) => t === v);
}

/** `SHA256:<base64 without padding>` of a key's wire form. */
export function fingerprintOf(wire: Buffer): string {
  return `SHA256:${createHash("sha256").update(wire).digest("base64").replace(/=+$/, "")}`;
}

/** `SHA256:<base64 without padding>` of a key's 32 raw bytes: its identity, whatever its type prefix or application. */
export function keyMaterialOf(raw: Buffer): string {
  return fingerprintOf(raw);
}

/** True when two keys are one key: the same raw key material (whatever their type, application, comment or name). */
export function sameKeyMaterial(a: SshPublicKey, b: SshPublicKey): boolean {
  return a.raw.equals(b.raw);
}

/** The Ed25519 field prime, 2^255 - 19. */
const ED25519_P = (1n << 255n) - 19n;

function littleEndian(b: Buffer): bigint {
  return BigInt(`0x${Buffer.from(b).reverse().toString("hex")}`);
}

/**
 * The y coordinates of the eight points of small order (libsodium's list; deploy-retire.test.ts multiplies each by 8 and
 * reaches the identity): 0 and 1, p - 1, and the two of order 8. Nobody holds a private key for such a point, and their
 * signatures can be forged, so a key on one of them is refused.
 */
const SMALL_ORDER_Y: readonly bigint[] = [
  0n,
  1n,
  ED25519_P - 1n,
  littleEndian(
    Buffer.from("26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05", "hex"),
  ),
  littleEndian(
    Buffer.from("c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a", "hex"),
  ),
];

/**
 * True when 32 bytes are the CANONICAL encoding of an Ed25519 point that is not of small order: y (the low 255 bits,
 * little-endian) below p, and not one of the small-order points (which are also the only points whose sign bit can be
 * set redundantly, x = 0). Every other point has exactly one encoding, so the raw bytes name one key.
 */
export function isCanonicalKeyPoint(raw: Buffer): boolean {
  if (raw.length !== 32) return false;
  const y = Buffer.from(raw);
  y.writeUInt8(y.readUInt8(31) & 0x7f, 31);
  const value = littleEndian(y);
  return value < ED25519_P && !SMALL_ORDER_Y.includes(value);
}

/** A key's wire form → the key, or null when it is not an accepted Ed25519 key. */
export function parsePublicKeyWire(wire: Buffer): SshPublicKey | null {
  const r = new WireReader(wire);
  const typeBytes = r.string();
  if (typeBytes === null) return null;
  const type = typeBytes.toString("latin1");
  if (!isKeyType(type)) return null;
  const raw = r.string();
  if (raw === null || !isCanonicalKeyPoint(raw)) return null;
  let application: string | null = null;
  if (type === "sk-ssh-ed25519@openssh.com") {
    const app = r.string();
    if (app === null || app.length === 0 || app.length > 255) return null;
    application = app.toString("utf8");
  }
  if (!r.done()) return null;
  return {
    type,
    raw: Buffer.from(raw),
    application,
    wire: Buffer.from(wire),
    fingerprint: fingerprintOf(wire),
    material: keyMaterialOf(raw),
  };
}

/** Strict base64 (standard alphabet, canonical padding), or null. */
function strictBase64(text: string): Buffer | null {
  if (text.length === 0 || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text))
    return null;
  const b = Buffer.from(text, "base64");
  return b.toString("base64") === text ? b : null;
}

/** An authorized_keys style line (`<type> <base64> [comment]`) → the key, or null. */
export function parsePublicKeyLine(line: string): SshPublicKey | null {
  const parts = line.trim().split(/\s+/);
  const [type, b64] = parts;
  if (type === undefined || b64 === undefined || !isKeyType(type)) return null;
  const wire = strictBase64(b64);
  if (wire === null) return null;
  const key = parsePublicKeyWire(wire);
  return key !== null && key.type === type ? key : null;
}

export interface SshSignature {
  /** The signer's key, as embedded in the signature. */
  publicKey: Buffer;
  namespace: string;
  hashAlgorithm: "sha256" | "sha512";
  /** The signature field, still in wire form (type, bytes and, for sk keys, flags and counter). */
  signature: Buffer;
}

/** An armored SSH signature (`-----BEGIN SSH SIGNATURE-----` …) → its parts, or null when it is anything else. */
export function parseArmoredSignature(text: string): SshSignature | null {
  if (text.length > SIGNATURE_MAX_CHARS) return null;
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 3 || lines[0] !== ARMOR_BEGIN || lines[lines.length - 1] !== ARMOR_END)
    return null;
  const blob = strictBase64(lines.slice(1, -1).join(""));
  if (blob === null) return null;
  const r = new WireReader(blob);
  const magic = r.bytes(MAGIC.length);
  if (magic === null || !magic.equals(MAGIC)) return null;
  if (r.uint32() !== 1) return null;
  const publicKey = r.string();
  const namespace = r.string();
  const reserved = r.string();
  const hash = r.string();
  const signature = r.string();
  if (
    publicKey === null ||
    namespace === null ||
    reserved === null ||
    hash === null ||
    signature === null
  )
    return null;
  if (!r.done() || reserved.length !== 0) return null;
  const hashAlgorithm = hash.toString("latin1");
  if (hashAlgorithm !== "sha256" && hashAlgorithm !== "sha512") return null;
  return {
    publicKey: Buffer.from(publicKey),
    namespace: namespace.toString("utf8"),
    hashAlgorithm,
    signature: Buffer.from(signature),
  };
}

/** The bytes an SSH signature signs (PROTOCOL.sshsig): magic, namespace, reserved, hash name, H(message). */
export function signedData(
  message: Buffer,
  namespace: string,
  hashAlgorithm: "sha256" | "sha512",
): Buffer {
  return Buffer.concat([
    MAGIC,
    sshString(namespace),
    sshString(Buffer.alloc(0)),
    sshString(hashAlgorithm),
    sshString(createHash(hashAlgorithm).update(message).digest()),
  ]);
}

function ed25519Verify(raw: Buffer, data: Buffer, sig: Buffer): boolean {
  if (sig.length !== 64) return false;
  try {
    const key = createPublicKey({
      key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") },
      format: "jwk",
    });
    return verify(null, data, key, sig);
  } catch {
    return false;
  }
}

/**
 * True only when `armored` is an SSH signature over exactly `message`, in `namespace`, made by `key` (the key embedded in
 * the signature must BE `key`, byte for byte). An sk key's signature must carry the user-presence flag.
 */
export function verifySshSignature(
  message: string | Buffer,
  armored: string,
  key: SshPublicKey,
  namespace: string = RETIRE_NAMESPACE,
): boolean {
  const parsed = parseArmoredSignature(armored);
  if (parsed === null || parsed.namespace !== namespace || !parsed.publicKey.equals(key.wire))
    return false;
  const body = typeof message === "string" ? Buffer.from(message, "utf8") : message;
  const data = signedData(body, namespace, parsed.hashAlgorithm);
  const r = new WireReader(parsed.signature);
  const type = r.string();
  const sig = r.string();
  if (type === null || sig === null || type.toString("latin1") !== key.type) return false;
  if (key.type === "ssh-ed25519") return r.done() && ed25519Verify(key.raw, data, sig);
  const flags = r.byte();
  const counter = r.bytes(4);
  if (flags === null || counter === null || !r.done() || key.application === null) return false;
  if ((flags & SK_USER_PRESENT) === 0) return false;
  const skData = Buffer.concat([
    createHash("sha256").update(key.application, "utf8").digest(),
    Buffer.from([flags]),
    counter,
    createHash("sha256").update(data).digest(),
  ]);
  return ed25519Verify(key.raw, skData, sig);
}
