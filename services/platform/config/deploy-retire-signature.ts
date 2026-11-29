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
 * the user-presence flag). Every other key type is refused outright, with its name in the reason (r7, CTO Idris 29 Nov
 * 2026): ECDSA (`ecdsa-sha2-nistp256/384/521`, `sk-ecdsa-sha2-nistp256@openssh.com`), RSA (`ssh-rsa`, `rsa-sha2-256`,
 * `rsa-sha2-512`), DSA (`ssh-dss`), certificates (`*-cert-v01@openssh.com`) and any unknown name. Nothing compares an
 * ECDSA x coordinate or an RSA modulus: those keys never get that far.
 *
 * One key, one identity (r5, r7, CTO Idris 29 Nov 2026): both accepted types carry the same 32-byte Ed25519 public
 * key, and whoever holds its private key can sign in BOTH formats (an sk signature is an Ed25519 signature over bytes
 * software can build, flags included). Whoever holds the scalar a of A = aB also holds -a, the scalar of -A (the same
 * y, the other x: the same 32 bytes with the sign bit, the top bit of byte 31, flipped), and can sign as -A with any
 * Ed25519 code that takes a scalar. So a key's identity is its CANONICAL key material (`material`, the SHA-256 of the
 * 32 bytes with the sign bit cleared, `canonicalKeyBytes`), never its type prefix, its sign bit, its FIDO application,
 * its comment or the name it is listed under: A and -A are one key. Only the canonical encoding of a point that is not
 * of small order is accepted (y below p, on the curve, and in the prime-order subgroup: no A + T with T of small order,
 * which one scalar also signs for), so the only accepted keys that share one `material` are A and -A, and both are one
 * person.
 *
 * The canonical material is for comparing identities only. A signature is always verified under the exact key listed
 * (its exact 32 bytes, wire form and type): nothing here normalises the key a signature is checked against.
 */

/** The signature namespace (`ssh-keygen -Y sign -n <namespace>`): a signature made for anything else never verifies. */
export const RETIRE_NAMESPACE = "deploy-retire@academorix.com";

export type SshKeyType = "ssh-ed25519" | "sk-ssh-ed25519@openssh.com";
export const SSH_KEY_TYPES: readonly SshKeyType[] = ["ssh-ed25519", "sk-ssh-ed25519@openssh.com"];

export interface SshPublicKey {
  type: SshKeyType;
  /** The 32-byte Ed25519 public key, exactly as listed: what a signature is verified under. */
  raw: Buffer;
  /** The FIDO application of an sk key (`ssh:` by default), else null. */
  application: string | null;
  /** The key's wire form (what the fingerprint and a signature's embedded key are made of). */
  wire: Buffer;
  /** `SHA256:<base64, no padding>`, as `ssh-keygen -l` prints it. */
  fingerprint: string;
  /**
   * `SHA256:<base64, no padding>` of the 32 key bytes with the sign bit cleared (`canonicalKeyBytes`): the same for one
   * key whatever its type prefix, sign bit (A or -A), application or comment. Two entries, or a proposer and an
   * approver, with one `material` are one person. Identity only: never used to verify a signature.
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

/** The longest key type name quoted back in a refusal (a type is a short ASCII name; anything longer is cut). */
const TYPE_SHOWN_MAX = 64;

/**
 * Why a key type is refused, or null for the two accepted ones (`ssh-ed25519`, `sk-ssh-ed25519@openssh.com`). Every
 * other name is refused outright: ECDSA, sk-ECDSA, RSA (`ssh-rsa`, `rsa-sha2-*`), DSA, certificates and unknown names.
 */
export function keyTypeRefusal(type: string): string | null {
  return isKeyType(type) ? null : typeRefused(type);
}

function typeRefused(type: string): string {
  const shown = type.length > TYPE_SHOWN_MAX ? `${type.slice(0, TYPE_SHOWN_MAX)}...` : type;
  return `key type ${JSON.stringify(shown)} is refused: only ${SSH_KEY_TYPES.join(" and ")} are accepted`;
}

/** `SHA256:<base64 without padding>` of a key's wire form. */
export function fingerprintOf(wire: Buffer): string {
  return `SHA256:${createHash("sha256").update(wire).digest("base64").replace(/=+$/, "")}`;
}

/** Clears the sign bit of an Ed25519 encoding, the top bit of byte 31 (it picks x or -x for the y below it). */
const SIGN_BIT_CLEARED = 0x7f;

/**
 * A key's 32 bytes with the sign bit cleared: the same for A and -A (one y, the two x), whose private scalars are a and
 * -a, so one person holds both. A copy: the key itself, which signatures are verified under, is never changed.
 */
export function canonicalKeyBytes(raw: Buffer): Buffer {
  const out = Buffer.from(raw);
  const last = out.length - 1;
  if (last >= 0) out.writeUInt8(out.readUInt8(last) & SIGN_BIT_CLEARED, last);
  return out;
}

/**
 * `SHA256:<base64 without padding>` of a key's canonical bytes (`canonicalKeyBytes`): its identity, whatever its type
 * prefix, sign bit or application.
 */
export function keyMaterialOf(raw: Buffer): string {
  return fingerprintOf(canonicalKeyBytes(raw));
}

/**
 * True when two keys are one key: the same canonical key bytes, so A and -A, under either type, application, comment
 * or name, are one key.
 */
export function sameKeyMaterial(a: SshPublicKey, b: SshPublicKey): boolean {
  return canonicalKeyBytes(a.raw).equals(canonicalKeyBytes(b.raw));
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

/** The order of the Ed25519 base point (the prime-order subgroup), 2^252 + 27742317777372353535851937790883648493. */
const ED25519_L = (1n << 252n) + 27742317777372353535851937790883648493n;

function fieldMod(a: bigint): bigint {
  const r = a % ED25519_P;
  return r < 0n ? r + ED25519_P : r;
}

function fieldPow(base: bigint, exp: bigint): bigint {
  let out = 1n;
  let b = fieldMod(base);
  for (let e = exp; e > 0n; e >>= 1n) {
    if ((e & 1n) === 1n) out = fieldMod(out * b);
    b = fieldMod(b * b);
  }
  return out;
}

/** The curve constant d = -121665 / 121666, and a square root of -1 (RFC 8032 5.1). */
const ED25519_D = fieldMod(-121665n * fieldPow(121666n, ED25519_P - 2n));
const SQRT_M1 = fieldPow(2n, (ED25519_P - 1n) / 4n);

/** RFC 8032 5.1.3: the x for y and a sign bit, or null when no point has that y (or x = 0 with the sign bit set). */
function recoverX(y: bigint, sign: bigint): bigint | null {
  const u = fieldMod(y * y - 1n);
  const v = fieldMod(ED25519_D * y * y + 1n);
  let x = fieldMod(u * fieldPow(v, 3n) * fieldPow(u * fieldPow(v, 7n), (ED25519_P - 5n) / 8n));
  const vx2 = fieldMod(v * x * x);
  if (vx2 !== u) {
    if (vx2 !== fieldMod(-u)) return null;
    x = fieldMod(x * SQRT_M1);
  }
  if (x === 0n && sign === 1n) return null;
  return (x & 1n) === sign ? x : fieldMod(-x);
}

/** A point in extended coordinates (X:Y:Z:T): x = X/Z, y = Y/Z, xy = T/Z. */
interface ExtPoint {
  X: bigint;
  Y: bigint;
  Z: bigint;
  T: bigint;
}

/** The unified addition for a = -1 (RFC 8032 5.1.4), complete on Ed25519, so it also doubles. */
function extAdd(p: ExtPoint, q: ExtPoint): ExtPoint {
  const a = fieldMod((p.Y - p.X) * (q.Y - q.X));
  const b = fieldMod((p.Y + p.X) * (q.Y + q.X));
  const c = fieldMod(2n * ED25519_D * p.T * q.T);
  const d = fieldMod(2n * p.Z * q.Z);
  const e = b - a;
  const f = d - c;
  const g = d + c;
  const h = b + a;
  return {
    X: fieldMod(e * f),
    Y: fieldMod(g * h),
    Z: fieldMod(f * g),
    T: fieldMod(e * h),
  };
}

/** True when [L]P is the identity: P lies in the prime-order subgroup, with no small-order (torsion) part. */
function inPrimeOrderSubgroup(x: bigint, y: bigint): boolean {
  let out: ExtPoint = { X: 0n, Y: 1n, Z: 1n, T: 0n };
  let add: ExtPoint = { X: x, Y: y, Z: 1n, T: fieldMod(x * y) };
  for (let e = ED25519_L; e > 0n; e >>= 1n) {
    if ((e & 1n) === 1n) out = extAdd(out, add);
    add = extAdd(add, add);
  }
  return out.X === 0n && out.Y === out.Z;
}

/**
 * True when 32 bytes are the CANONICAL encoding of an Ed25519 point of the prime-order subgroup that is not of small
 * order: y (the low 255 bits, little-endian) below p, not one of the small-order points (which are also the only points
 * whose sign bit can be set redundantly, x = 0), on the curve, and with no small-order part ([L]A is the identity).
 * Every such point has exactly one encoding; its negation (the sign bit flipped) is another point with the same y, held
 * by the same person, which is why identity masks the sign bit (`canonicalKeyBytes`). A + T (T of small order) is
 * refused outright: whoever holds A's scalar signs as A + T too (Ed25519 verify without the cofactor accepts it when 8
 * divides the challenge, which the signer retries for), and its y differs from A's, so no mask could fold it in (r7).
 * Every key `ssh-keygen` makes is aB, in the subgroup, so no honest key is refused.
 */
export function isCanonicalKeyPoint(raw: Buffer): boolean {
  if (raw.length !== 32) return false;
  const y = littleEndian(canonicalKeyBytes(raw));
  if (y >= ED25519_P || SMALL_ORDER_Y.includes(y)) return false;
  const x = recoverX(y, BigInt(raw.readUInt8(31) >> 7));
  return x !== null && inPrimeOrderSubgroup(x, y);
}

/** A key read, or why it is refused (the reason names no key bytes, only a type name at most). */
export type KeyRead = { ok: true; key: SshPublicKey } | { ok: false; why: string };

/** A key's wire form → the key, or why it is not an accepted Ed25519 key. */
export function readPublicKeyWire(wire: Buffer): KeyRead {
  const r = new WireReader(wire);
  const typeBytes = r.string();
  if (typeBytes === null) return { ok: false, why: "the key blob is malformed" };
  const type = typeBytes.toString("latin1");
  if (!isKeyType(type)) return { ok: false, why: typeRefused(type) };
  const raw = r.string();
  if (raw === null || !isCanonicalKeyPoint(raw))
    return {
      ok: false,
      why: "the key is not the canonical encoding of an Ed25519 point of prime order",
    };
  let application: string | null = null;
  if (type === "sk-ssh-ed25519@openssh.com") {
    const app = r.string();
    if (app === null || app.length === 0 || app.length > 255)
      return { ok: false, why: "the hardware key's FIDO application is malformed" };
    application = app.toString("utf8");
  }
  if (!r.done()) return { ok: false, why: "the key blob has trailing bytes" };
  return {
    ok: true,
    key: {
      type,
      raw: Buffer.from(raw),
      application,
      wire: Buffer.from(wire),
      fingerprint: fingerprintOf(wire),
      material: keyMaterialOf(raw),
    },
  };
}

/** A key's wire form → the key, or null when it is not an accepted Ed25519 key. */
export function parsePublicKeyWire(wire: Buffer): SshPublicKey | null {
  const read = readPublicKeyWire(wire);
  return read.ok ? read.key : null;
}

/** Strict base64 (standard alphabet, canonical padding), or null. */
function strictBase64(text: string): Buffer | null {
  if (text.length === 0 || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text))
    return null;
  const b = Buffer.from(text, "base64");
  return b.toString("base64") === text ? b : null;
}

/**
 * An authorized_keys style line (`<type> <base64> [comment]`) → the key, or why it is refused. A type other than the two
 * accepted ones is refused outright, before its blob is read, whether the line or the blob names it.
 */
export function readPublicKeyLine(line: string): KeyRead {
  const parts = line.trim().split(/\s+/);
  const [type, b64] = parts;
  if (type === undefined || type === "")
    return { ok: false, why: "it is not an SSH public key line (<type> <base64> [comment])" };
  const refused = keyTypeRefusal(type);
  if (refused !== null) return { ok: false, why: refused };
  if (b64 === undefined)
    return { ok: false, why: "it is not an SSH public key line (<type> <base64> [comment])" };
  const wire = strictBase64(b64);
  if (wire === null) return { ok: false, why: "the key is not strict base64" };
  const read = readPublicKeyWire(wire);
  if (!read.ok) return read;
  if (read.key.type !== type)
    return { ok: false, why: `the line says ${type} but the key blob is ${read.key.type}` };
  return read;
}

/** An authorized_keys style line (`<type> <base64> [comment]`) → the key, or null. */
export function parsePublicKeyLine(line: string): SshPublicKey | null {
  const read = readPublicKeyLine(line);
  return read.ok ? read.key : null;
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
