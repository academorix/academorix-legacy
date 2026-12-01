import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  approverTable,
  parseRetire,
  RETIRE_EVENT,
  RETIRE_HEADER,
  retireText,
  serveRecordRetire,
  type NewRetire,
  type RetireAppend,
  type RetireAuditLine,
  type RetireDeps,
  type RetireText,
} from "../modules/deploy_retire/functions/deploy-retire";
import {
  RETIRE_APPROVERS,
  type RetireApprover,
} from "../modules/deploy_retire/functions/deploy-retire-approvers";
import {
  canonicalKeyBytes,
  fingerprintOf,
  isCanonicalKeyPoint,
  keyMaterialOf,
  keyTypeRefusal,
  parseArmoredSignature,
  parsePublicKeyLine,
  readPublicKeyLine,
  RETIRE_NAMESPACE,
  sameKeyMaterial,
  signedData,
  SSH_KEY_TYPES,
  sshString,
  verifySshSignature,
} from "../modules/deploy_retire/functions/deploy-retire-signature";

/*
 * The roll ledger's retire list (ACA-2851 r4), the pure rules, with fakes and throw-away keys only (no Encore, no
 * database, no real token, no real person's key). Threat model under test: one person cannot create a retire
 * (self-approval refused; each signature checked under the named person's own listed key, over this exact retire); any
 * bad token answers the identical 404 before the body is read or anything is written; there is no route that changes or
 * removes a retire, and the table refuses it (migration 5); no token is in an answer or an audit line. That a retire can
 * never make an unapplied file pass is proved on the guard side (packages/academorix/cli/__tests__/ci/migration-retire.test.mjs).
 *
 * r5 (the canonical key rule, ACA-2851 round 5): no path lets one key count twice. A key is its canonical key material
 * (r7, below: the 32
 * bytes with the sign bit cleared): the same private key signs as `ssh-ed25519` AND as `sk-ssh-ed25519@openssh.com` (any
 * application), so listing it twice under two names and two type prefixes must not make two people. The list refuses
 * that when it loads, a retire with one key material on both sides is refused again, only one encoding of a key is
 * accepted, and no answer or audit line carries a token, a signature or a key.
 *
 * r7 (CTO Idris 29 Nov 2026): a key is its CANONICAL material, the 32 bytes with the sign bit cleared. Whoever holds the
 * scalar a of A holds -a, the scalar of -A (the same bytes with the sign bit flipped), and this file signs as -A with
 * that scalar to prove it; so A and -A under two names are refused when the list loads and at approval, across both
 * type prefixes. Every key type other than ssh-ed25519 and sk-ssh-ed25519@openssh.com (ECDSA, sk-ECDSA, RSA, DSA,
 * certificates, unknown names) is refused outright, at load and at approval, one test per type. Signatures are still
 * verified under the exact listed key, and honest distinct keys (a -A on its own included) still sign, verify and retire.
 */

const TOKEN = "fake-deploy-guard-token-for-tests-0123456789";
const OTHER = "fake-deploy-guard-token-for-tests-9876543210";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const H = (c: string) => c.repeat(64);
const NOW = Date.parse("2026-11-30T12:00:00Z");
const ISSUED = "2026-11-30T11:00:00Z";

const here = fileURLToPath(new URL(".", import.meta.url));
const services = fileURLToPath(new URL("../../../..", import.meta.url));

// ---- throw-away keys and signatures, built exactly as `ssh-keygen -Y sign` builds them ----------------------------------

interface TestKey {
  name: string;
  line: string;
  wire: Buffer;
  priv: KeyObject;
  /** The 32 raw public key bytes. */
  raw: Buffer;
  /** An sk key's FIDO application; null for a plain ssh-ed25519 key. */
  application: string | null;
  /** Makes an Ed25519 signature over `data` with this key's private scalar. */
  sign: (data: Buffer) => Buffer;
}

function rawPublic(pub: KeyObject): Buffer {
  const jwk = pub.export({ format: "jwk" });
  return Buffer.from(jwk.x ?? "", "base64url");
}

/** A key line for a private key: plain `ssh-ed25519` when `application` is null, else `sk-ssh-ed25519@openssh.com`. */
function keyFrom(
  name: string,
  priv: KeyObject,
  raw: Buffer,
  application: string | null,
  signer: (data: Buffer) => Buffer = (data) => sign(null, data, priv),
): TestKey {
  const type = application === null ? "ssh-ed25519" : "sk-ssh-ed25519@openssh.com";
  const parts = [sshString(type), sshString(raw)];
  if (application !== null) parts.push(sshString(application));
  const wire = Buffer.concat(parts);
  return {
    name,
    line: `${type} ${wire.toString("base64")} ${name}@test`,
    wire,
    priv,
    raw,
    application,
    sign: signer,
  };
}

function makeKey(name: string, sk = false): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return keyFrom(name, privateKey, rawPublic(publicKey), sk ? "ssh:" : null);
}

/** The SAME private key listed again under another name and type prefix (or FIDO application): one person, one key. */
function sameKeyAs(k: TestKey, name: string, application: string | null): TestKey {
  return keyFrom(name, k.priv, k.raw, application, k.sign);
}

/**
 * The NEGATION of a key, -A (its bytes with the sign bit flipped), listed under another name and type prefix, signing
 * with the scalar -a that the holder of A already has: one person, one key (r7). Call it inside a test (it uses the
 * point arithmetic further down).
 */
function negationOf(k: TestKey, name: string, application: string | null): TestKey {
  const neg = negatedSigner(k.priv, k.raw);
  return keyFrom(name, k.priv, neg.raw, application, neg.sign);
}

function armor(blob: Buffer): string {
  const b64 = blob.toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 70) lines.push(b64.slice(i, i + 70));
  return ["-----BEGIN SSH SIGNATURE-----", ...lines, "-----END SSH SIGNATURE-----", ""].join("\n");
}

function sshsig(
  message: string,
  key: TestKey,
  opts: { namespace?: string; hash?: "sha256" | "sha512"; flags?: number; embed?: Buffer } = {},
): string {
  const namespace = opts.namespace ?? RETIRE_NAMESPACE;
  const hash = opts.hash ?? "sha512";
  const data = signedData(Buffer.from(message, "utf8"), namespace, hash);
  let field: Buffer;
  if (key.application === null)
    field = Buffer.concat([sshString("ssh-ed25519"), sshString(key.sign(data))]);
  else {
    const flags = opts.flags ?? 0x01;
    const counter = Buffer.from([0, 0, 0, 7]);
    const skData = Buffer.concat([
      createHash("sha256").update(key.application).digest(),
      Buffer.from([flags]),
      counter,
      createHash("sha256").update(data).digest(),
    ]);
    field = Buffer.concat([
      sshString("sk-ssh-ed25519@openssh.com"),
      sshString(key.sign(skData)),
      Buffer.from([flags]),
      counter,
    ]);
  }
  const version = Buffer.alloc(4);
  version.writeUInt32BE(1, 0);
  return armor(
    Buffer.concat([
      Buffer.from("SSHSIG", "ascii"),
      version,
      sshString(opts.embed ?? key.wire),
      sshString(namespace),
      sshString(Buffer.alloc(0)),
      sshString(hash),
      sshString(field),
    ]),
  );
}

const ANA = makeKey("ana");
const BEN = makeKey("ben");
const CAM = makeKey("cam", true);
const LIST: RetireApprover[] = [ANA, BEN, CAM].map((k) => ({ name: k.name, key: k.line }));

const TEXT: RetireText = {
  env: "staging-gcp",
  record: 17,
  recordDigest: H("e"),
  reason: "forged file list on staging, see ACA-2851",
  proposer: "ana",
  approver: "ben",
  issued: ISSUED,
};

function body(
  over: Partial<RetireText> = {},
  sig: { p?: string; a?: string } = {},
  signer?: [TestKey, TestKey],
) {
  const t = { ...TEXT, ...over };
  const [pk, ak] = signer ?? [ANA, BEN];
  const text = retireText(t);
  return {
    env: t.env,
    record: t.record,
    recordDigest: t.recordDigest,
    reason: t.reason,
    issued: t.issued,
    proposer: { name: t.proposer, signature: sig.p ?? sshsig(text, pk) },
    approver: { name: t.approver, signature: sig.a ?? sshsig(text, ak) },
  };
}

/** A fake store with the table's rules: one retire per record, bound to an existing record of the environment. */
function fakeStore(records: { id: number; env: string; digest: string }[]) {
  const rows: (NewRetire & { id: number })[] = [];
  const append = async (r: NewRetire): Promise<RetireAppend> => {
    if (!records.some((x) => x.id === r.record && x.env === r.env && x.digest === r.recordDigest)) {
      const dup = rows.find((x) => x.record === r.record && x.env === r.env);
      return dup ? { kind: "duplicate", id: dup.id } : { kind: "no_record" };
    }
    const dup = rows.find((x) => x.record === r.record);
    if (dup) return { kind: "duplicate", id: dup.id };
    rows.push({ ...r, id: rows.length + 1 });
    return { kind: "inserted", id: rows.length };
  };
  return { rows, append };
}

function deps(over: Partial<RetireDeps> = {}, text: () => string = () => JSON.stringify(body())) {
  const audits: RetireAuditLine[] = [];
  const calls = { admit: 0, body: 0, append: 0 };
  const store = fakeStore([{ id: 17, env: "staging-gcp", digest: H("e") }]);
  const d: RetireDeps = {
    header: TOKEN,
    configured: TOKEN,
    admit: async () => {
      calls.admit++;
      return true;
    },
    readBody: async () => {
      calls.body++;
      return { ok: true, text: text() };
    },
    running: { env: "staging-gcp", revision: SHA, deployId: "deploy-9" },
    now: () => NOW,
    approvers: LIST,
    append: async (r) => {
      calls.append++;
      return store.append(r);
    },
    audit: (l) => audits.push(l),
    ...over,
  };
  return { d, audits, calls, store };
}

// ---- r7: keys of every refused type ------------------------------------------------------------------------------------

/** An SSH `mpint` (a leading zero byte when the top bit is set). */
function mpint(b: Buffer): Buffer {
  return sshString((b.readUInt8(0) & 0x80) === 0 ? b : Buffer.concat([Buffer.alloc(1), b]));
}

function ecdsaPoint(namedCurve: string): Buffer {
  const jwk = generateKeyPairSync("ec", { namedCurve }).publicKey.export({ format: "jwk" });
  return Buffer.concat([
    Buffer.from([4]),
    Buffer.from(jwk.x ?? "", "base64url"),
    Buffer.from(jwk.y ?? "", "base64url"),
  ]);
}

/** One key of each refused type, shaped as OpenSSH writes it (ECDSA and RSA are real throw-away keys). */
function refusedKeys(): { type: string; wire: Buffer }[] {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({
    format: "jwk",
  });
  const rsaParts = [
    mpint(Buffer.from(rsa.e ?? "", "base64url")),
    mpint(Buffer.from(rsa.n ?? "", "base64url")),
  ];
  const ecdsa = (type: string, curve: string, named: string, sk: boolean) => ({
    type,
    wire: Buffer.concat([
      sshString(type),
      sshString(curve),
      sshString(ecdsaPoint(named)),
      ...(sk ? [sshString("ssh:")] : []),
    ]),
  });
  return [
    ecdsa("ecdsa-sha2-nistp256", "nistp256", "prime256v1", false),
    ecdsa("ecdsa-sha2-nistp384", "nistp384", "secp384r1", false),
    ecdsa("ecdsa-sha2-nistp521", "nistp521", "secp521r1", false),
    ecdsa("sk-ecdsa-sha2-nistp256@openssh.com", "nistp256", "prime256v1", true),
    ...["ssh-rsa", "rsa-sha2-256", "rsa-sha2-512"].map((type) => ({
      type,
      wire: Buffer.concat([sshString(type), ...rsaParts]),
    })),
    {
      type: "ssh-dss",
      wire: Buffer.concat([
        sshString("ssh-dss"),
        ...[128, 20, 128, 128].map((n) => mpint(randomBytes(n))),
      ]),
    },
    {
      type: "ssh-ed25519-cert-v01@openssh.com",
      wire: Buffer.concat([
        sshString("ssh-ed25519-cert-v01@openssh.com"),
        sshString(randomBytes(32)),
        sshString(ANA.raw),
      ]),
    },
    {
      type: "sk-ssh-ed25519-cert-v01@openssh.com",
      wire: Buffer.concat([
        sshString("sk-ssh-ed25519-cert-v01@openssh.com"),
        sshString(randomBytes(32)),
        sshString(ANA.raw),
        sshString("ssh:"),
      ]),
    },
    {
      type: "ssh-ed448",
      wire: Buffer.concat([sshString("ssh-ed448"), sshString(randomBytes(57))]),
    },
    {
      type: "x-unknown-key@example.com",
      wire: Buffer.concat([sshString("x-unknown-key@example.com"), sshString(ANA.raw)]),
    },
  ];
}

const REFUSED = refusedKeys();
const lineOfRefused = (k: { type: string; wire: Buffer }, type = k.type) =>
  `${type} ${k.wire.toString("base64")} someone@test`;

/** An armored SSH signature in the refused type, embedding that key (its signature bytes are throw-away). */
function foreignSig(message: string, k: { type: string; wire: Buffer }): string {
  const version = Buffer.alloc(4);
  version.writeUInt32BE(1, 0);
  return armor(
    Buffer.concat([
      Buffer.from("SSHSIG", "ascii"),
      version,
      sshString(k.wire),
      sshString(RETIRE_NAMESPACE),
      sshString(Buffer.alloc(0)),
      sshString("sha512"),
      sshString(Buffer.concat([sshString(k.type), sshString(randomBytes(64))])),
    ]),
  );
}

// ---- the signed text --------------------------------------------------------------------------------------------------

describe("the signed text (packages/academorix/cli/__tests__/ci/migration-retire.test.mjs pins the same vector)", () => {
  it("is one `key: value` per line in a fixed order with a final newline", () => {
    const vector = retireText({
      env: "staging-gcp",
      record: 17,
      recordDigest: H("e"),
      reason: "forged file list for staging test vector",
      proposer: "vector-proposer",
      approver: "vector-approver",
      issued: "2026-11-29T16:20:00Z",
    });
    expect(vector.split("\n")[0]).toBe(RETIRE_HEADER);
    expect(vector.endsWith("\n")).toBe(true);
    expect(createHash("sha256").update(vector).digest("hex")).toBe(
      "e7815ab2780a79e7b3d0071d3ae72150d06eb5b974d2739aead9f8cc985f692b",
    );
  });
});

// ---- SSH signatures ---------------------------------------------------------------------------------------------------

describe("SSH signatures", () => {
  // Made with OpenSSH `ssh-keygen -Y sign -n deploy-retire@academorix.com` on box 1 over the vector above; the private
  // keys were deleted at once. Public keys and signatures only: neither is a secret.
  const vectorText = retireText({
    env: "staging-gcp",
    record: 17,
    recordDigest: H("e"),
    reason: "forged file list for staging test vector",
    proposer: "vector-proposer",
    approver: "vector-approver",
    issued: "2026-11-29T16:20:00Z",
  });
  const vectorProposer = parsePublicKeyLine(
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIp+RYOjB33x1wj60Q6C+OiqIjloSdhSuhZjF0Y5G5jl vector-proposer",
  );
  const vectorApprover = parsePublicKeyLine(
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIO/kTJ8yPtTHwM1sbmSlYgRdNXkNLG0mZAvJbDCkgQh5 vector-approver",
  );
  const proposerSig = [
    "-----BEGIN SSH SIGNATURE-----",
    "U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgin5Fg6MHffHXCPrRDoL46KoiOW",
    "hJ2FK6FmMXRjkbmOUAAAAcZGVwbG95LXJldGlyZUBhY2FkZW1vcml4LmNvbQAAAAAAAAAG",
    "c2hhNTEyAAAAUwAAAAtzc2gtZWQyNTUxOQAAAEA42ziuy6AmUXic6b14gz71jTmn5YiKfY",
    "ymXq/e2cbi6TCDzUX1seQ6exEqVm5KEvX8SG57TG0vn6NORG0sF6QB",
    "-----END SSH SIGNATURE-----",
  ].join("\n");
  const approverSig = [
    "-----BEGIN SSH SIGNATURE-----",
    "U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAg7+RMnzI+1MfAzWxuZKViBF01eQ",
    "0sbSZkC8lsMKSBCHkAAAAcZGVwbG95LXJldGlyZUBhY2FkZW1vcml4LmNvbQAAAAAAAAAG",
    "c2hhNTEyAAAAUwAAAAtzc2gtZWQyNTUxOQAAAEDcEh+B7MdPRzoyIw8jp/rYvXzuYBvr7z",
    "GScE4EZTr42G11GoB9LtCHUW2PtcjzKHjhh+sPxwBTh7saCqM53SoM",
    "-----END SSH SIGNATURE-----",
  ].join("\n");

  it("verifies OpenSSH's own signatures, each only under its own key", () => {
    if (vectorProposer === null || vectorApprover === null)
      throw new Error("vector keys must parse");
    expect(vectorProposer.fingerprint).toBe(fingerprintOf(vectorProposer.wire));
    expect(verifySshSignature(vectorText, proposerSig, vectorProposer)).toBe(true);
    expect(verifySshSignature(vectorText, approverSig, vectorApprover)).toBe(true);
    // Swapped: each signature embeds its signer's key, so it never verifies under the other person's.
    expect(verifySshSignature(vectorText, proposerSig, vectorApprover)).toBe(false);
    expect(verifySshSignature(vectorText, approverSig, vectorProposer)).toBe(false);
    // One changed character of the text, or another namespace: no.
    expect(
      verifySshSignature(
        vectorText.replace("record: 17", "record: 18"),
        proposerSig,
        vectorProposer,
      ),
    ).toBe(false);
    expect(verifySshSignature(vectorText, proposerSig, vectorProposer, "git")).toBe(false);
  });

  it("refuses a signature whose embedded key is not the listed one, another namespace, or a malformed blob", () => {
    const text = retireText(TEXT);
    // Signed by ana, but claiming to embed ben's key: refused (the key must be the listed one AND sign).
    expect(verifySshSignature(text, sshsig(text, ANA, { embed: BEN.wire }), keyOf(BEN))).toBe(
      false,
    );
    expect(verifySshSignature(text, sshsig(text, ANA, { namespace: "file" }), keyOf(ANA))).toBe(
      false,
    );
    expect(verifySshSignature(text, sshsig(text, ANA, { hash: "sha256" }), keyOf(ANA))).toBe(true);
    expect(
      parseArmoredSignature(
        "-----BEGIN SSH SIGNATURE-----\nnot base64!\n-----END SSH SIGNATURE-----",
      ),
    ).toBeNull();
    expect(parseArmoredSignature("")).toBeNull();
    expect(parseArmoredSignature("x".repeat(5_000))).toBeNull();
  });

  it("a hardware key (sk-ssh-ed25519) verifies only with the user-presence flag", () => {
    const text = retireText(TEXT);
    expect(verifySshSignature(text, sshsig(text, CAM), keyOf(CAM))).toBe(true);
    expect(verifySshSignature(text, sshsig(text, CAM, { flags: 0x00 }), keyOf(CAM))).toBe(false);
  });

  it("public key lines: only ssh-ed25519 and sk-ssh-ed25519, strict base64, type matching the blob", () => {
    expect(parsePublicKeyLine(ANA.line)?.type).toBe("ssh-ed25519");
    expect(parsePublicKeyLine(CAM.line)?.application).toBe("ssh:");
    expect(parsePublicKeyLine(`ssh-rsa ${ANA.wire.toString("base64")}`)).toBeNull();
    expect(
      parsePublicKeyLine(`sk-ssh-ed25519@openssh.com ${ANA.wire.toString("base64")}`),
    ).toBeNull();
    expect(parsePublicKeyLine("ssh-ed25519 AAAA")).toBeNull();
    expect(parsePublicKeyLine("")).toBeNull();
  });

  it("one key, one encoding: a non-canonical encoding or a small-order point is refused under either type", () => {
    const lineOf = (raw: Buffer, sk: boolean) => {
      const type = sk ? "sk-ssh-ed25519@openssh.com" : "ssh-ed25519";
      const parts = [sshString(type), sshString(raw)];
      if (sk) parts.push(sshString("ssh:"));
      return `${type} ${Buffer.concat(parts).toString("base64")}`;
    };
    // The eight points of small order (the whole torsion subgroup, which has eight elements): each is a valid point,
    // 8·P is the identity, they are pairwise different, and none is accepted as a key.
    const smallOrder = [
      "0100000000000000000000000000000000000000000000000000000000000000", // identity
      "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", // y = p - 1, order 2
      "0000000000000000000000000000000000000000000000000000000000000000", // y = 0, order 4
      "0000000000000000000000000000000000000000000000000000000000000080",
      "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05", // order 8
      "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85",
      "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
      "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa",
    ].map((h) => Buffer.from(h, "hex"));
    const points = smallOrder.map((raw) => pointOf(raw));
    for (const pt of points) {
      expect(onCurve(pt)).toBe(true);
      expect(timesEight(pt)).toEqual(IDENTITY);
    }
    expect(new Set(points.map((pt) => `${pt.x}:${pt.y}`)).size).toBe(8);
    // A second encoding of a point: y at or above p (the same y minus p), or x = 0 with the sign bit set.
    const nonCanonical = [
      "edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", // y = p, i.e. 0
      "eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", // y = p + 1, i.e. 1
      "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", // y = 2^255 - 1
      "0100000000000000000000000000000000000000000000000000000000000080", // identity, sign bit set
      "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff", // y = p - 1, sign bit set
    ].map((h) => Buffer.from(h, "hex"));
    for (const raw of nonCanonical) expect(decodePoint(raw)).toBeNull();
    for (const raw of [...smallOrder, ...nonCanonical]) {
      expect(isCanonicalKeyPoint(raw)).toBe(false);
      expect(parsePublicKeyLine(lineOf(raw, false))).toBeNull();
      expect(parsePublicKeyLine(lineOf(raw, true))).toBeNull();
    }
    // Real keys: on the curve, not of small order, in the prime-order subgroup, accepted; their bytes are their only
    // encoding (their negation is the same key, r7).
    for (let i = 0; i < 16; i++) {
      const k = makeKey(`real-${i}`);
      const pt = pointOf(k.raw);
      expect(onCurve(pt)).toBe(true);
      expect(timesEight(pt)).not.toEqual(IDENTITY);
      expect(isCanonicalKeyPoint(k.raw)).toBe(true);
      expect(parsePublicKeyLine(k.line)?.material).toBe(keyMaterialOf(k.raw));
    }
  });
});

// ---- Ed25519 point arithmetic (RFC 8032 section 5.1), to prove the small-order list rather than trust it ----------------

const FIELD_P = (1n << 255n) - 19n;
const fmod = (a: bigint) => ((a % FIELD_P) + FIELD_P) % FIELD_P;
function fpow(base: bigint, exp: bigint): bigint {
  let out = 1n;
  let b = fmod(base);
  for (let e = exp; e > 0n; e >>= 1n) {
    if ((e & 1n) === 1n) out = fmod(out * b);
    b = fmod(b * b);
  }
  return out;
}
const finv = (a: bigint) => fpow(a, FIELD_P - 2n);
const CURVE_D = fmod(-121665n * finv(121666n));
const SQRT_M1 = fpow(2n, (FIELD_P - 1n) / 4n);
interface Point {
  x: bigint;
  y: bigint;
}
const IDENTITY: Point = { x: 0n, y: 1n };

/** RFC 8032 5.1.3: 32 bytes → the point, or null when they encode none (or not canonically). */
function decodePoint(raw: Buffer): Point | null {
  const signBit = raw.readUInt8(31) >> 7;
  const yBytes = Buffer.from(raw);
  yBytes.writeUInt8(yBytes.readUInt8(31) & 0x7f, 31);
  const y = BigInt(`0x${Buffer.from(yBytes).reverse().toString("hex")}`);
  if (y >= FIELD_P) return null;
  const u = fmod(y * y - 1n);
  const v = fmod(CURVE_D * y * y + 1n);
  let x = fmod(u * fpow(v, 3n) * fpow(u * fpow(v, 7n), (FIELD_P - 5n) / 8n));
  const vx2 = fmod(v * x * x);
  if (vx2 !== u) {
    if (vx2 !== fmod(-u)) return null;
    x = fmod(x * SQRT_M1);
  }
  if (x === 0n && signBit === 1) return null;
  if ((x & 1n) !== BigInt(signBit)) x = fmod(-x);
  return { x, y };
}

/** The point 32 bytes encode; throws (failing the test) when they encode none. */
function pointOf(raw: Buffer): Point {
  const pt = decodePoint(raw);
  if (pt === null) throw new Error(`${raw.toString("hex")} encodes no point`);
  return pt;
}

function onCurve(p: Point): boolean {
  return fmod(-p.x * p.x + p.y * p.y) === fmod(1n + CURVE_D * p.x * p.x * p.y * p.y);
}

/** Twisted Edwards addition (a = -1), complete for Ed25519. */
function addPoints(a: Point, b: Point): Point {
  const t = fmod(CURVE_D * a.x * b.x * a.y * b.y);
  return {
    x: fmod((a.x * b.y + a.y * b.x) * finv(1n + t)),
    y: fmod((a.y * b.y + a.x * b.x) * finv(1n - t)),
  };
}

function timesEight(p: Point): Point {
  let q = p;
  for (let i = 0; i < 3; i++) q = addPoints(q, q);
  return q;
}

// ---- Ed25519 signing with a scalar (RFC 8032 section 5.1.6), to sign as -A with the scalar -a (r7) ---------------------

/** The order of the base point, 2^252 + 27742317777372353535851937790883648493. */
const GROUP_L = (1n << 252n) + 27742317777372353535851937790883648493n;
/** The base point B (y = 4/5, x even), from its RFC 8032 encoding. */
const BASE_ENCODED = Buffer.from(
  "5866666666666666666666666666666666666666666666666666666666666666",
  "hex",
);

/** Extended coordinates (X:Y:Z:T), x = X/Z, y = Y/Z, xy = T/Z: additions without a field inversion each. */
interface Ext {
  X: bigint;
  Y: bigint;
  Z: bigint;
  T: bigint;
}
const toExt = (p: Point): Ext => ({ X: p.x, Y: p.y, Z: 1n, T: fmod(p.x * p.y) });
function fromExt(p: Ext): Point {
  const zi = finv(p.Z);
  return { x: fmod(p.X * zi), y: fmod(p.Y * zi) };
}
/** The unified addition for a = -1 (RFC 8032 5.1.4): complete on Ed25519, so it doubles too. */
function extAdd(p: Ext, q: Ext): Ext {
  const a = fmod((p.Y - p.X) * (q.Y - q.X));
  const b = fmod((p.Y + p.X) * (q.Y + q.X));
  const c = fmod(2n * CURVE_D * p.T * q.T);
  const d = fmod(2n * p.Z * q.Z);
  const e = b - a;
  const f = d - c;
  const g = d + c;
  const h = b + a;
  return { X: fmod(e * f), Y: fmod(g * h), Z: fmod(f * g), T: fmod(e * h) };
}
function scalarMult(k: bigint, p: Point): Point {
  let out = toExt(IDENTITY);
  let add = toExt(p);
  for (let e = k; e > 0n; e >>= 1n) {
    if ((e & 1n) === 1n) out = extAdd(out, add);
    add = extAdd(add, add);
  }
  return fromExt(out);
}
/** RFC 8032 5.1.2: y little-endian, the sign bit (top bit of byte 31) set when x is odd. */
function encodePoint(p: Point): Buffer {
  const out = Buffer.from(p.y.toString(16).padStart(64, "0"), "hex").reverse();
  if ((p.x & 1n) === 1n) out.writeUInt8(out.readUInt8(31) | 0x80, 31);
  return out;
}
const leScalar = (b: Buffer) => BigInt(`0x${Buffer.from(b).reverse().toString("hex")}`);
const scalarBytes = (n: bigint) => Buffer.from(n.toString(16).padStart(64, "0"), "hex").reverse();
const sha512 = (...parts: Buffer[]) => createHash("sha512").update(Buffer.concat(parts)).digest();

/**
 * From an Ed25519 private key (its seed, as the holder of A has it): -A and a signer for -A with the scalar -a. The
 * bytes of -A are A's with only the sign bit flipped; the signatures are ordinary Ed25519 ones that node:crypto verifies
 * under -A.
 */
/** The secret scalar a (mod L) and the nonce prefix of an Ed25519 private key, from its seed (RFC 8032 5.1.5). */
function secretOf(priv: KeyObject): { a: bigint; prefix: Buffer } {
  const seed = Buffer.from(priv.export({ format: "jwk" }).d ?? "", "base64url");
  const h = sha512(seed);
  const clamped = Buffer.from(h.subarray(0, 32));
  clamped.writeUInt8(clamped.readUInt8(0) & 248, 0);
  clamped.writeUInt8((clamped.readUInt8(31) & 127) | 64, 31);
  return { a: leScalar(clamped) % GROUP_L, prefix: Buffer.from(h.subarray(32, 64)) };
}

function negatedSigner(
  priv: KeyObject,
  raw: Buffer,
): { raw: Buffer; sign: (data: Buffer) => Buffer } {
  const { a, prefix } = secretOf(priv);
  const negA = (GROUP_L - a) % GROUP_L;
  const base = pointOf(BASE_ENCODED);
  const negRaw = encodePoint(scalarMult(negA, base));
  const flipped = Buffer.from(raw);
  flipped.writeUInt8(flipped.readUInt8(31) ^ 0x80, 31);
  if (!negRaw.equals(flipped)) throw new Error("-a·B must be A with the sign bit flipped");
  return {
    raw: negRaw,
    sign: (data) => {
      const r = leScalar(sha512(prefix, Buffer.from("negated", "ascii"), data)) % GROUP_L;
      const big = encodePoint(scalarMult(r, base));
      const k = leScalar(sha512(big, negRaw, data)) % GROUP_L;
      return Buffer.concat([big, scalarBytes((r + k * negA) % GROUP_L)]);
    },
  };
}

/**
 * A signature that node:crypto accepts under `variant` (A + T, T of small order), made with A's own scalar a: Ed25519
 * verify without the cofactor checks [S]B = R + [k](A + T), which holds once the order of T divides the challenge k, so
 * the signer retries the nonce until it does (about eight tries for T of order 8).
 */
function torsionSignature(priv: KeyObject, variant: Buffer, data: Buffer): Buffer {
  const { a, prefix } = secretOf(priv);
  const base = pointOf(BASE_ENCODED);
  for (let i = 0; i < 256; i++) {
    const r = leScalar(sha512(prefix, Buffer.from(`torsion-${i}`, "ascii"), data)) % GROUP_L;
    const big = encodePoint(scalarMult(r, base));
    const k = leScalar(sha512(big, variant, data)) % GROUP_L;
    const sig = Buffer.concat([big, scalarBytes((r + k * a) % GROUP_L)]);
    if (nodeVerifies(variant, data, sig)) return sig;
  }
  throw new Error("no signature under A + T in 256 tries");
}

/** Node's own Ed25519 verify under exactly these 32 bytes. */
function nodeVerifies(raw: Buffer, data: Buffer, sig: Buffer): boolean {
  const key = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") },
    format: "jwk",
  });
  return verify(null, data, key, sig);
}

function keyOf(k: TestKey) {
  const key = parsePublicKeyLine(k.line);
  if (key === null) throw new Error(`test key ${k.name} must parse`);
  return key;
}

// ---- the approver list ------------------------------------------------------------------------------------------------

describe("the approver list", () => {
  it("this release's list is usable: handles, accepted public keys, every name and key once, no private key", () => {
    expect(approverTable(RETIRE_APPROVERS).ok).toBe(true);
    const src = readFileSync(
      join(here, "../modules/deploy_retire/functions/deploy-retire-approvers.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/PRIVATE KEY|BEGIN OPENSSH/);
  });

  it("one person, one entry: a name or a key listed twice makes the whole list unusable", () => {
    expect(approverTable(LIST).ok).toBe(true);
    expect(approverTable([...LIST, { name: "ana", key: makeKey("x").line }]).ok).toBe(false);
    expect(approverTable([...LIST, { name: "dan", key: ANA.line }]).ok).toBe(false);
    expect(approverTable([{ name: "Ana", key: ANA.line }]).ok).toBe(false);
    expect(approverTable([{ name: "ana", key: "ssh-rsa AAAA" }]).ok).toBe(false);
  });

  it("a key is its canonical material: the same bytes under either type, application or comment are one key", () => {
    const plain = keyOf(ANA);
    const hardware = keyOf(sameKeyAs(ANA, "ana-hw", "ssh:"));
    const otherApp = keyOf(sameKeyAs(ANA, "ana-app", "ssh:deploy"));
    // Different wire forms and fingerprints (what r4 compared) ...
    expect(new Set([plain.fingerprint, hardware.fingerprint, otherApp.fingerprint]).size).toBe(3);
    // ... one key material: the identity every rule compares.
    expect(new Set([plain.material, hardware.material, otherApp.material])).toEqual(
      new Set([keyMaterialOf(ANA.raw)]),
    );
    expect(sameKeyMaterial(plain, hardware)).toBe(true);
    expect(sameKeyMaterial(hardware, otherApp)).toBe(true);
    expect(sameKeyMaterial(plain, keyOf(BEN))).toBe(false);
    expect(sameKeyMaterial(keyOf(CAM), keyOf(sameKeyAs(CAM, "cam-soft", null)))).toBe(true);
  });

  it("the same key as ssh-ed25519 and as sk-ssh-ed25519 under two names is refused when the table loads", () => {
    const hardware = sameKeyAs(ANA, "ana-hw", "ssh:");
    for (const list of [
      [ANA, hardware, BEN],
      [hardware, BEN, ANA],
      [CAM, sameKeyAs(CAM, "cam-soft", null), BEN],
      [CAM, sameKeyAs(CAM, "cam-app", "ssh:other"), BEN],
      [
        ANA,
        {
          ...ANA,
          name: "ana-two",
          line: `${ANA.line.split(" ").slice(0, 2).join(" ")} other@host`,
        },
      ],
    ]) {
      const table = approverTable(list.map((k) => ({ name: k.name, key: k.line })));
      expect(table.ok).toBe(false);
      expect(table.ok ? "" : table.why).toMatch(/key material is listed under another name too/);
    }
  });
});

// ---- the body ---------------------------------------------------------------------------------------------------------

describe("the body", () => {
  it("accepts exactly { env, record, recordDigest, reason, issued, proposer, approver }", () => {
    expect(parseRetire(body()).ok).toBe(true);
  });

  it("refuses anything else", () => {
    const b = body();
    for (const bad of [
      null,
      [],
      { ...b, extra: 1 },
      { ...b, env: "Staging" },
      { ...b, record: 0 },
      { ...b, record: "17" },
      { ...b, record: 1.5 },
      { ...b, recordDigest: H("E") },
      { ...b, reason: "short" },
      { ...b, reason: "two\nlines of reason text" },
      { ...b, reason: " leading space reason" },
      { ...b, reason: "non-ascii reason café text" },
      { ...b, reason: "x".repeat(501) },
      { ...b, issued: "2026-11-30 11:00:00" },
      { ...b, issued: "2026-02-30T11:00:00Z" },
      { ...b, proposer: { name: "ana" } },
      { ...b, proposer: { name: "ana", signature: "", extra: 1 } },
      { ...b, approver: { name: "B", signature: "x" } },
      { ...b, approver: { name: "ben", signature: "x".repeat(5_000) } },
    ])
      expect(parseRetire(bad).ok).toBe(false);
  });
});

// ---- the endpoint -----------------------------------------------------------------------------------------------------

describe("POST: the token, before anything is read or written", () => {
  it("unset or short secret, missing, empty, repeated or wrong token: the identical 404; body and store untouched", async () => {
    const answers: unknown[] = [];
    for (const over of [
      { configured: undefined },
      { configured: "short" },
      { header: undefined },
      { header: "" },
      { header: [TOKEN, TOKEN] },
      { header: OTHER },
    ]) {
      const r = deps(over);
      const answer = await serveRecordRetire(r.d);
      answers.push(answer);
      expect(answer).toEqual({ status: 404, body: { code: "not_found", message: "not found" } });
      expect(r.calls.body).toBe(0);
      expect(r.calls.append).toBe(0);
      expect(r.audits.map((a) => [a.outcome, a.record, a.proposer, a.approver])).toEqual([
        ["refused", null, null, null],
      ]);
      expect(JSON.stringify(r.audits)).not.toContain(TOKEN);
    }
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
  });

  it("over the per-address limit: 429 before the token is compared; nothing read", async () => {
    const r = deps({ admit: async () => false, header: OTHER });
    const answer = await serveRecordRetire(r.d);
    expect(answer.status).toBe(429);
    expect(r.calls.body).toBe(0);
    expect(r.calls.append).toBe(0);
  });
});

describe("POST: two different people, each really checked", () => {
  it("self-approval (one name as proposer and approver) is refused before any signature is read", async () => {
    const r = deps({}, () =>
      JSON.stringify(body({ approver: "ana" }, { p: "not a signature", a: "not a signature" })),
    );
    const answer = await serveRecordRetire(r.d);
    expect(answer.status).toBe(403);
    expect(r.audits.map((a) => a.reason)).toEqual(["self_approval"]);
    expect(r.calls.append).toBe(0);
  });

  it("one person signing for both names is refused: the approver's signature must be the approver's key", async () => {
    const r = deps({}, () => JSON.stringify(body({}, {}, [ANA, ANA])));
    const answer = await serveRecordRetire(r.d);
    expect(answer).toEqual({
      status: 403,
      body: {
        code: "permission_denied",
        message: "the approver's signature does not verify for this retire",
      },
    });
    expect(r.calls.append).toBe(0);
    expect(r.audits.map((a) => [a.reason, a.proposer, a.approver])).toEqual([
      ["bad_signature", null, null],
    ]);
  });

  it("one key listed under two names cannot approve itself: the list is refused whole", async () => {
    const twin: RetireApprover[] = [
      { name: "ana", key: ANA.line },
      { name: "ana-alt", key: ANA.line },
    ];
    const r = deps({ approvers: twin }, () =>
      JSON.stringify(body({ approver: "ana-alt" }, {}, [ANA, ANA])),
    );
    expect((await serveRecordRetire(r.d)).status).toBe(403);
    expect(r.audits.map((a) => a.reason)).toEqual(["approvers_invalid"]);
    expect(r.calls.append).toBe(0);
  });

  it("the same key as ssh-ed25519 and as sk-ssh-ed25519 under two names cannot approve: refused, nothing written", async () => {
    // One person, one private key, listed twice: as `ssh-ed25519` (ana) and as `sk-ssh-ed25519@openssh.com` (ana-hw).
    const hardware = sameKeyAs(ANA, "ana-hw", "ssh:");
    const twin: RetireApprover[] = [ANA, hardware, BEN].map((k) => ({ name: k.name, key: k.line }));
    const text = retireText({ ...TEXT, approver: "ana-hw" });
    // The hole r5 closes was real: that one key makes a valid signature in BOTH formats, user-presence flag included.
    expect(verifySshSignature(text, sshsig(text, ANA), keyOf(ANA))).toBe(true);
    expect(verifySshSignature(text, sshsig(text, hardware), keyOf(hardware))).toBe(true);
    const orders: [string, string, TestKey, TestKey][] = [
      ["ana", "ana-hw", ANA, hardware],
      ["ana-hw", "ana", hardware, ANA],
    ];
    for (const [proposer, approver, pk, ak] of orders) {
      const r = deps({ approvers: twin }, () =>
        JSON.stringify(body({ proposer, approver }, {}, [pk, ak])),
      );
      const answer = await serveRecordRetire(r.d);
      expect(answer.status).toBe(403);
      expect(r.audits.map((a) => [a.reason, a.proposer, a.approver])).toEqual([
        ["approvers_invalid", null, null],
      ]);
      expect(r.calls.append).toBe(0);
      expect(r.store.rows).toHaveLength(0);
    }
  });

  it("a retire whose two keys are one key material is refused before any signature is checked", () => {
    // The list cannot hold one key material twice, so the endpoint's own check is defence in depth: the rule it applies.
    expect(sameKeyMaterial(keyOf(ANA), keyOf(sameKeyAs(ANA, "ana-hw", "ssh:")))).toBe(true);
    expect(sameKeyMaterial(keyOf(ANA), keyOf(BEN))).toBe(false);
    const src = readFileSync(
      join(here, "../modules/deploy_retire/functions/deploy-retire.ts"),
      "utf8",
    );
    const serve = src.slice(src.indexOf("export async function serveRecordRetire("));
    expect(serve).toMatch(
      /if \(sameKeyMaterial\(proposerKey, approverKey\)\)\s+return refuse\(\s+"self_approval"/,
    );
    expect(serve.indexOf("sameKeyMaterial(proposerKey, approverKey)")).toBeLessThan(
      serve.indexOf("verifySshSignature("),
    );
    // Nothing compares keys by their wire form (type prefix + application) any more.
    expect(src).not.toMatch(/\.wire\.equals\(|wire\.toString\(/);
  });

  it("a name that is not on the list, or an empty list, signs nothing", async () => {
    const cases: [Partial<RetireText>, RetireApprover[]][] = [
      [{ approver: "eve" }, LIST],
      [{}, []],
      [{}, [{ name: "ana", key: ANA.line }]],
    ];
    for (const [over, approvers] of cases) {
      const r = deps({ approvers }, () => JSON.stringify(body(over)));
      expect((await serveRecordRetire(r.d)).status).toBe(403);
      expect(r.audits.map((a) => a.reason)).toEqual(["unknown_person"]);
      expect(r.calls.append).toBe(0);
    }
  });

  it("signatures bind the exact retire: signed for another record, environment, reason or digest, they fail", async () => {
    for (const changed of [
      { record: 18 },
      { env: "production-gcp" },
      { reason: "a different reason entirely" },
      { recordDigest: H("f") },
      { issued: "2026-11-30T11:00:01Z" },
    ]) {
      const signedFor = retireText({ ...TEXT, ...changed });
      const r = deps({}, () =>
        JSON.stringify(body({}, { p: sshsig(signedFor, ANA), a: sshsig(signedFor, BEN) })),
      );
      expect((await serveRecordRetire(r.d)).status).toBe(403);
      expect(r.audits.map((a) => a.reason)).toEqual(["bad_signature"]);
      expect(r.calls.append).toBe(0);
    }
  });

  it("another environment: 409; an issue time over 72 hours old or in the future: 400; nothing written", async () => {
    const env = deps({}, () => JSON.stringify(body({ env: "production-gcp" })));
    expect((await serveRecordRetire(env.d)).status).toBe(409);
    for (const issued of ["2026-11-27T11:59:59Z", "2026-11-30T12:05:01Z"]) {
      const r = deps({}, () => JSON.stringify(body({ issued })));
      expect((await serveRecordRetire(r.d)).status).toBe(400);
      expect(r.audits.map((a) => a.reason)).toEqual(["expired"]);
      expect(r.calls.append).toBe(0);
    }
  });

  it("a malformed or oversized body: 400 / 413, nothing written", async () => {
    const big = deps({ readBody: async () => ({ ok: false, reason: "too_large" }) });
    expect((await serveRecordRetire(big.d)).status).toBe(413);
    const junk = deps({}, () => "{");
    expect((await serveRecordRetire(junk.d)).status).toBe(400);
    expect(big.calls.append + junk.calls.append).toBe(0);
  });
});

describe("POST: retired, once, bound to a record of this environment", () => {
  it("retired: both fingerprints and signatures stored; the audit names both people and never the token", async () => {
    const r = deps();
    const answer = await serveRecordRetire(r.d);
    expect(answer).toEqual({ status: 200, body: { retired: true, id: 1, record: 17 } });
    const row = r.store.rows[0];
    expect(row?.proposerKey).toBe(keyOf(ANA).fingerprint);
    expect(row?.approverKey).toBe(keyOf(BEN).fingerprint);
    expect(row?.proposerKeyMaterial).toBe(keyMaterialOf(ANA.raw));
    expect(row?.approverKeyMaterial).toBe(keyMaterialOf(BEN.raw));
    expect(row?.proposer).toBe("ana");
    expect(row?.approver).toBe("ben");
    expect(r.audits).toEqual([
      {
        audit: RETIRE_EVENT,
        outcome: "retired",
        reason: null,
        id: 1,
        record: 17,
        proposer: "ana",
        approver: "ben",
        revision: SHA,
      },
    ]);
    expect(JSON.stringify([r.audits, answer])).not.toContain(TOKEN);
    expect(JSON.stringify(r.audits)).not.toContain("SSH SIGNATURE");
  });

  it("a hardware-key approver works like any other", async () => {
    const r = deps({}, () => JSON.stringify(body({ approver: "cam" }, {}, [ANA, CAM])));
    expect((await serveRecordRetire(r.d)).status).toBe(200);
  });

  it("one retire per record: a replay (or a second retire) appends nothing and answers the first", async () => {
    const r = deps();
    await serveRecordRetire(r.d);
    const again = await serveRecordRetire(r.d);
    expect(again).toEqual({ status: 200, body: { retired: false, id: 1, record: 17 } });
    expect(r.store.rows).toHaveLength(1);
    expect(r.audits.map((a) => a.outcome)).toEqual(["retired", "duplicate"]);
  });

  it("a record this environment does not hold with that digest: 409, nothing written", async () => {
    for (const over of [{ record: 99 }, { recordDigest: H("a") }]) {
      const r = deps({}, () => JSON.stringify(body(over)));
      expect((await serveRecordRetire(r.d)).status).toBe(409);
      expect(r.store.rows).toHaveLength(0);
      expect(r.audits.map((a) => a.reason)).toEqual(["no_record"]);
    }
  });
});

describe("never logged: the token, a signature or a key", () => {
  it("no answer and no audit line, on any path, carries the token, a signature, a key or its material", async () => {
    const hardware = sameKeyAs(ANA, "ana-hw", "ssh:");
    const twin: RetireApprover[] = [ANA, hardware, BEN].map((k) => ({ name: k.name, key: k.line }));
    // r7: A and -A under two names, and an approver with a refused key type.
    const negated = negationOf(ANA, "ana-neg", "ssh:");
    const negTwin: RetireApprover[] = [ANA, negated, BEN].map((k) => ({
      name: k.name,
      key: k.line,
    }));
    const rsaLike = REFUSED.find((k) => k.type === "ssh-rsa");
    if (rsaLike === undefined) throw new Error("the refused keys hold an ssh-rsa key");
    const withRsa: RetireApprover[] = [
      { name: "ana", key: ANA.line },
      { name: "ben", key: lineOfRefused(rsaLike) },
    ];
    const paths: { over: Partial<RetireDeps>; text?: () => string }[] = [
      { over: {} },
      { over: { header: OTHER } },
      { over: { admit: async () => false } },
      { over: {}, text: () => "{" },
      { over: {}, text: () => JSON.stringify({ ...body(), extra: 1 }) },
      { over: {}, text: () => JSON.stringify(body({ env: "production-gcp" })) },
      { over: {}, text: () => JSON.stringify(body({ issued: "2026-11-01T00:00:00Z" })) },
      { over: {}, text: () => JSON.stringify(body({ approver: "ana" })) },
      {
        over: { approvers: twin },
        text: () => JSON.stringify(body({ approver: "ana-hw" }, {}, [ANA, hardware])),
      },
      {
        over: { approvers: negTwin },
        text: () => JSON.stringify(body({ approver: "ana-neg" }, {}, [ANA, negated])),
      },
      { over: { approvers: withRsa }, text: () => JSON.stringify(body()) },
      { over: {}, text: () => JSON.stringify(body({ approver: "eve" })) },
      { over: {}, text: () => JSON.stringify(body({}, {}, [ANA, ANA])) },
      { over: {}, text: () => JSON.stringify(body({ record: 99 })) },
    ];
    const secrets = [
      TOKEN,
      OTHER,
      "SSH SIGNATURE",
      Buffer.from("SSHSIG").toString("base64").slice(0, 8),
      ...[ANA, BEN, CAM, hardware, negated].flatMap((k) => [
        k.wire.toString("base64"),
        keyMaterialOf(k.raw),
        fingerprintOf(k.raw),
        fingerprintOf(k.wire),
      ]),
      rsaLike.wire.toString("base64"),
      fingerprintOf(rsaLike.wire),
    ];
    const seen = new Set<string>();
    for (const { over, text } of paths) {
      const r = deps(over, text);
      const answer = await serveRecordRetire(r.d);
      seen.add(r.audits.map((a) => a.reason ?? a.outcome).join(","));
      expect(r.audits).toHaveLength(1);
      const out = JSON.stringify([answer, r.audits]);
      for (const secret of secrets) expect(out).not.toContain(secret);
    }
    // Every path above was really taken (one audit reason each).
    expect(seen).toEqual(
      new Set([
        "retired",
        "mismatch",
        "rate_limited",
        "invalid",
        "wrong_env",
        "expired",
        "self_approval",
        "approvers_invalid",
        "unknown_person",
        "bad_signature",
        "no_record",
      ]),
    );
  });
});

// ---- r7: one key whatever its sign bit; only ssh-ed25519 and sk-ssh-ed25519 ------------------------------------------

const entries = (keys: TestKey[]): RetireApprover[] =>
  keys.map((k) => ({ name: k.name, key: k.line }));

describe("r7: A and -A are one key (the canonical material masks the sign bit)", () => {
  it("canonicalKeyBytes clears only the sign bit, on a copy; a key is verified under its exact bytes", () => {
    const neg = negationOf(ANA, "ana-neg", null);
    expect(neg.raw.readUInt8(31) ^ ANA.raw.readUInt8(31)).toBe(0x80);
    expect(neg.raw.subarray(0, 31)).toEqual(ANA.raw.subarray(0, 31));
    expect(canonicalKeyBytes(neg.raw)).toEqual(canonicalKeyBytes(ANA.raw));
    expect(canonicalKeyBytes(neg.raw).readUInt8(31) & 0x80).toBe(0);
    const before = Buffer.from(neg.raw);
    canonicalKeyBytes(neg.raw);
    expect(neg.raw).toEqual(before);
    const a = keyOf(ANA);
    const n = keyOf(neg);
    // The parsed key keeps its exact bytes (what verify uses); only its material is canonical.
    expect(n.raw).toEqual(neg.raw);
    expect(a.raw).toEqual(ANA.raw);
    expect(n.material).toBe(a.material);
    expect(n.material).toBe(keyMaterialOf(ANA.raw));
    expect(n.material).toBe(fingerprintOf(canonicalKeyBytes(neg.raw)));
    expect(n.fingerprint).not.toBe(a.fingerprint);
    expect(sameKeyMaterial(a, n)).toBe(true);
    expect(sameKeyMaterial(n, a)).toBe(true);
    // Verification is not normalised: A's signature never verifies as -A's, nor the reverse, nor with a swapped embed.
    const text = retireText(TEXT);
    expect(verifySshSignature(text, sshsig(text, ANA), n)).toBe(false);
    expect(verifySshSignature(text, sshsig(text, neg), a)).toBe(false);
    expect(verifySshSignature(text, sshsig(text, ANA, { embed: neg.wire }), n)).toBe(false);
    expect(verifySshSignature(text, sshsig(text, neg, { embed: ANA.wire }), a)).toBe(false);
  });

  it("the hole r7 closes is real: A's private key makes valid signatures as -A, as ssh-ed25519 and as sk", () => {
    const neg = negationOf(ANA, "ana-neg", null);
    const negHw = negationOf(ANA, "ana-neg-hw", "ssh:");
    const data = Buffer.from("any message at all", "utf8");
    expect(nodeVerifies(neg.raw, data, neg.sign(data))).toBe(true);
    expect(nodeVerifies(ANA.raw, data, neg.sign(data))).toBe(false);
    expect(nodeVerifies(neg.raw, data, ANA.sign(data))).toBe(false);
    expect(isCanonicalKeyPoint(neg.raw)).toBe(true);
    const text = retireText({ ...TEXT, approver: "ana-neg" });
    expect(verifySshSignature(text, sshsig(text, neg), keyOf(neg))).toBe(true);
    expect(verifySshSignature(text, sshsig(text, negHw), keyOf(negHw))).toBe(true);
    // The user-presence rule still holds for the negation's sk form.
    expect(verifySshSignature(text, sshsig(text, negHw, { flags: 0x00 }), keyOf(negHw))).toBe(
      false,
    );
  });

  it("only the sign bit is masked: flipping any other of the 256 bits gives another material", () => {
    for (const k of [ANA, BEN, CAM]) {
      const base = keyMaterialOf(k.raw);
      for (let bit = 0; bit < 256; bit++) {
        const raw = Buffer.from(k.raw);
        raw.writeUInt8(raw.readUInt8(bit >> 3) ^ (1 << (bit & 7)), bit >> 3);
        expect([bit, keyMaterialOf(raw) === base]).toEqual([bit, bit === 255]);
      }
    }
  });

  it("no third encoding: only A and -A share a material, both parse, and y + p is refused", () => {
    // Same canonical bytes means the same low 255 bits: the sign bit is the only free bit, so a material has at most two
    // encodings. y + p (a second encoding of a small y) is not canonical and is refused, so it never adds a third; and
    // A + T (T of small order), which A's own scalar also signs for, is refused outright (next tests). A multiple cA is
    // a new key like any other a person can make: telling it from a second person rests on the list's reviewer.
    for (const k of [ANA, BEN, CAM]) {
      const flipped = Buffer.from(k.raw);
      flipped.writeUInt8(flipped.readUInt8(31) ^ 0x80, 31);
      expect(isCanonicalKeyPoint(k.raw)).toBe(true);
      expect(isCanonicalKeyPoint(flipped)).toBe(true);
      expect(new Set([keyMaterialOf(k.raw), keyMaterialOf(flipped)]).size).toBe(1);
    }
    for (let y = 0; y < 19; y++) {
      const raw = Buffer.from(
        ((1n << 255n) - 19n + BigInt(y)).toString(16).padStart(64, "0"),
        "hex",
      ).reverse();
      const signed = Buffer.from(raw);
      signed.writeUInt8(signed.readUInt8(31) | 0x80, 31);
      for (const enc of [raw, signed]) {
        expect(isCanonicalKeyPoint(enc)).toBe(false);
        expect(
          parsePublicKeyLine(
            `ssh-ed25519 ${Buffer.concat([sshString("ssh-ed25519"), sshString(enc)]).toString("base64")}`,
          ),
        ).toBeNull();
      }
    }
  });

  it("A and -A under two names are refused when the table loads, across both type prefixes and in either order", () => {
    const lists: TestKey[][] = [
      [ANA, negationOf(ANA, "ana-neg", null), BEN],
      [negationOf(ANA, "ana-neg", null), ANA, BEN],
      [ANA, negationOf(ANA, "ana-neg-hw", "ssh:"), BEN],
      [negationOf(ANA, "ana-neg-hw", "ssh:"), ANA, BEN],
      [CAM, negationOf(CAM, "cam-neg", "ssh:"), BEN],
      [CAM, negationOf(CAM, "cam-neg-soft", null), BEN],
      [CAM, negationOf(CAM, "cam-neg-app", "ssh:other"), BEN],
      [sameKeyAs(ANA, "ana-hw", "ssh:"), negationOf(ANA, "ana-neg", null)],
    ];
    for (const list of lists) {
      const table = approverTable(entries(list));
      expect(table.ok).toBe(false);
      expect(table.ok ? "" : table.why).toMatch(
        /key material is listed under another name too \(one key, whatever its type or sign bit\)/,
      );
    }
    // Each one alone is an honest key: a list with only the negation loads.
    expect(approverTable(entries([negationOf(ANA, "ana-neg", null), BEN])).ok).toBe(true);
    expect(approverTable(entries([negationOf(CAM, "cam-neg", "ssh:"), BEN])).ok).toBe(true);
  });

  it("A and -A under two names cannot approve: refused at approval though both signatures verify; nothing written", async () => {
    for (const application of [null, "ssh:"]) {
      const neg = negationOf(ANA, "ana-neg", application);
      const twin = entries([ANA, neg, BEN]);
      const orders: [string, string, TestKey, TestKey][] = [
        ["ana", "ana-neg", ANA, neg],
        ["ana-neg", "ana", neg, ANA],
      ];
      for (const [proposer, approver, pk, ak] of orders) {
        const text = retireText({ ...TEXT, proposer, approver });
        expect(verifySshSignature(text, sshsig(text, pk), keyOf(pk))).toBe(true);
        expect(verifySshSignature(text, sshsig(text, ak), keyOf(ak))).toBe(true);
        const r = deps({ approvers: twin }, () =>
          JSON.stringify(body({ proposer, approver }, {}, [pk, ak])),
        );
        const answer = await serveRecordRetire(r.d);
        expect(answer.status).toBe(403);
        expect(r.audits.map((a) => [a.reason, a.proposer, a.approver])).toEqual([
          ["approvers_invalid", null, null],
        ]);
        expect(r.calls.append).toBe(0);
        expect(r.store.rows).toHaveLength(0);
      }
    }
  });

  it("the endpoint's own check behind the list, and every identity rule, compare the canonical material only", () => {
    expect(sameKeyMaterial(keyOf(ANA), keyOf(negationOf(ANA, "ana-neg", null)))).toBe(true);
    expect(sameKeyMaterial(keyOf(CAM), keyOf(negationOf(CAM, "cam-neg", null)))).toBe(true);
    expect(sameKeyMaterial(keyOf(ANA), keyOf(BEN))).toBe(false);
    const rules = readFileSync(
      join(here, "../modules/deploy_retire/functions/deploy-retire.ts"),
      "utf8",
    );
    // The rules never compare raw bytes, wire forms or fingerprints, and never hash a key themselves.
    expect(rules).not.toMatch(/\.raw\b|\.wire\b|keyMaterialOf\(|fingerprintOf\(|createHash/);
    expect(rules).toMatch(/seen\.has\(key\.material\)/);
    expect(rules).toMatch(
      /proposerKeyMaterial: proposerKey\.material,\s+approverKeyMaterial: approverKey\.material,/,
    );
    const sig = readFileSync(
      join(here, "../modules/deploy_retire/functions/deploy-retire-signature.ts"),
      "utf8",
    );
    const fnOf = (name: string) => {
      const from = sig.indexOf(`export function ${name}(`);
      return sig.slice(from, sig.indexOf("\n}\n", from));
    };
    expect(fnOf("keyMaterialOf")).toMatch(/fingerprintOf\(canonicalKeyBytes\(raw\)\)/);
    expect(fnOf("sameKeyMaterial")).toMatch(
      /canonicalKeyBytes\(a\.raw\)\.equals\(canonicalKeyBytes\(b\.raw\)\)/,
    );
    expect(fnOf("readPublicKeyWire")).toMatch(/material: keyMaterialOf\(raw\)/);
    // Verify uses the exact key: never the canonical bytes.
    expect(fnOf("verifySshSignature")).not.toMatch(/canonical|material/);
  });

  it("A + T (T of small order) is refused outright: A's scalar signs for it too, and its y is not A's", () => {
    // The seven points of small order other than the identity.
    const torsion = [
      "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
      "0000000000000000000000000000000000000000000000000000000000000000",
      "0000000000000000000000000000000000000000000000000000000000000080",
      "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
      "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85",
      "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
      "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa",
    ].map((h) => pointOf(Buffer.from(h, "hex")));
    const lineOf = (raw: Buffer, sk: boolean) => {
      const type = sk ? "sk-ssh-ed25519@openssh.com" : "ssh-ed25519";
      const parts = [sshString(type), sshString(raw)];
      if (sk) parts.push(sshString("ssh:"));
      return `${type} ${Buffer.concat(parts).toString("base64")} ana-t@test`;
    };
    for (const k of [ANA, BEN, CAM]) {
      const pt = pointOf(k.raw);
      for (const t of torsion) {
        const variant = encodePoint(addPoints(pt, t));
        expect(onCurve(pointOf(variant))).toBe(true);
        // Not A or -A: masking the sign bit cannot fold it in, so it is refused as a key.
        expect(canonicalKeyBytes(variant)).not.toEqual(canonicalKeyBytes(k.raw));
        expect(isCanonicalKeyPoint(variant)).toBe(false);
        for (const sk of [false, true]) {
          const read = readPublicKeyLine(lineOf(variant, sk));
          expect(read.ok ? "" : read.why).toBe(
            "the key is not the canonical encoding of an Ed25519 point of prime order",
          );
          const table = approverTable([
            { name: k.name, key: k.line },
            { name: "ana-t", key: lineOf(variant, sk) },
          ]);
          expect(table.ok ? "" : table.why).toMatch(
            /^approver ana-t has no accepted SSH public key: /,
          );
        }
      }
    }
    // The hole was real: with ANA's own scalar, node:crypto accepts a signature under A + T (T of order 8).
    const t8 = torsion[3];
    if (t8 === undefined) throw new Error("the torsion list holds an order-8 point");
    const variant = encodePoint(addPoints(pointOf(ANA.raw), t8));
    const data = Buffer.from("signed under A + T", "utf8");
    expect(nodeVerifies(variant, data, torsionSignature(ANA.priv, variant, data))).toBe(true);
  });

  it("a y that no point of the curve has is refused (it could never sign anyway)", () => {
    const offCurve: Buffer[] = [];
    for (let y = 2n; offCurve.length < 8 && y < 400n; y++) {
      const raw = Buffer.from(y.toString(16).padStart(64, "0"), "hex").reverse();
      if (decodePoint(raw) === null) offCurve.push(raw);
    }
    expect(offCurve).toHaveLength(8);
    for (const raw of offCurve) {
      expect(isCanonicalKeyPoint(raw)).toBe(false);
      const signed = Buffer.from(raw);
      signed.writeUInt8(signed.readUInt8(31) | 0x80, 31);
      expect(isCanonicalKeyPoint(signed)).toBe(false);
    }
  });

  it("an honest -A works end to end: signs, verifies under its exact key, retires; the stored material is canonical", async () => {
    const negBen = negationOf(BEN, "ben", null);
    const r = deps({ approvers: entries([ANA, negBen]) }, () =>
      JSON.stringify(body({}, {}, [ANA, negBen])),
    );
    expect(await serveRecordRetire(r.d)).toEqual({
      status: 200,
      body: { retired: true, id: 1, record: 17 },
    });
    const row = r.store.rows[0];
    expect(row?.approverKey).toBe(keyOf(negBen).fingerprint);
    expect(row?.approverKeyMaterial).toBe(keyMaterialOf(BEN.raw));
    expect(row?.approverKeyMaterial).toBe(fingerprintOf(canonicalKeyBytes(negBen.raw)));
    expect(row?.proposerKeyMaterial).toBe(keyMaterialOf(ANA.raw));
    expect(row?.proposerKeyMaterial).not.toBe(row?.approverKeyMaterial);
    // Whichever of BEN and -BEN carries the sign bit: its material is NOT the plain SHA-256 of its bytes.
    const withBit = (BEN.raw.readUInt8(31) & 0x80) === 0 ? negBen.raw : BEN.raw;
    expect(keyMaterialOf(withBit)).not.toBe(fingerprintOf(withBit));
    // A hardware -A approves too.
    const negCam = negationOf(CAM, "cam", "ssh:");
    const hw = deps({ approvers: entries([ANA, negCam]) }, () =>
      JSON.stringify(body({ approver: "cam" }, {}, [ANA, negCam])),
    );
    expect((await serveRecordRetire(hw.d)).status).toBe(200);
  });
});

describe("r7: only ssh-ed25519 and sk-ssh-ed25519@openssh.com keys; every other type is refused outright", () => {
  it("exactly two types are accepted, and the refused list covers ECDSA, sk-ECDSA, RSA, DSA, certificates, unknown", () => {
    expect([...SSH_KEY_TYPES]).toEqual(["ssh-ed25519", "sk-ssh-ed25519@openssh.com"]);
    for (const t of SSH_KEY_TYPES) expect(keyTypeRefusal(t)).toBeNull();
    expect(REFUSED.map((k) => k.type)).toEqual([
      "ecdsa-sha2-nistp256",
      "ecdsa-sha2-nistp384",
      "ecdsa-sha2-nistp521",
      "sk-ecdsa-sha2-nistp256@openssh.com",
      "ssh-rsa",
      "rsa-sha2-256",
      "rsa-sha2-512",
      "ssh-dss",
      "ssh-ed25519-cert-v01@openssh.com",
      "sk-ssh-ed25519-cert-v01@openssh.com",
      "ssh-ed448",
      "x-unknown-key@example.com",
    ]);
    // Case and look-alikes are other names: refused.
    for (const t of [
      "SSH-ED25519",
      "ssh-ed25519 ",
      "sk-ssh-ed25519",
      "ssh-ed25519@openssh.com",
      "",
    ])
      expect(keyTypeRefusal(t)).not.toBeNull();
    // A long name is cut in the reason, never echoed whole.
    expect(keyTypeRefusal("x".repeat(500))?.length).toBeLessThan(200);
  });

  for (const k of REFUSED) {
    describe(`key type ${k.type}`, () => {
      it("is refused when the table loads: as named, or hidden behind an accepted type name", () => {
        const refusal = `key type ${JSON.stringify(k.type)} is refused`;
        expect(keyTypeRefusal(k.type)).toContain(refusal);
        expect(parsePublicKeyLine(lineOfRefused(k))).toBeNull();
        const read = readPublicKeyLine(lineOfRefused(k));
        expect(read.ok ? "" : read.why).toContain(refusal);
        for (const disguise of SSH_KEY_TYPES) {
          const hidden = readPublicKeyLine(lineOfRefused(k, disguise));
          expect(hidden.ok ? "" : hidden.why).toContain(refusal);
        }
        for (const list of [
          [...LIST, { name: "dan", key: lineOfRefused(k) }],
          [{ name: "dan", key: lineOfRefused(k) }, ...LIST],
          [...LIST, { name: "dan", key: lineOfRefused(k, "ssh-ed25519") }],
        ]) {
          const table = approverTable(list);
          expect(table.ok).toBe(false);
          expect(table.ok ? "" : table.why).toContain(
            `approver dan has no accepted SSH public key: ${refusal}`,
          );
        }
      });

      it("is refused at approval: listed as either person the list signs nothing; signing in it never verifies", async () => {
        const text = retireText(TEXT);
        // Listed as the approver, then as the proposer: the whole list is unusable, nothing is written.
        for (const approvers of [
          [
            { name: "ana", key: ANA.line },
            { name: "ben", key: lineOfRefused(k) },
          ],
          [
            { name: "ana", key: lineOfRefused(k) },
            { name: "ben", key: BEN.line },
          ],
        ]) {
          const r = deps({ approvers }, () =>
            JSON.stringify(body({}, { p: foreignSig(text, k), a: foreignSig(text, k) })),
          );
          const answer = await serveRecordRetire(r.d);
          expect(answer).toMatchObject({
            status: 403,
            body: {
              code: "permission_denied",
              message: expect.stringContaining(`key type ${JSON.stringify(k.type)} is refused`),
            },
          });
          expect(r.audits.map((a) => [a.reason, a.proposer, a.approver])).toEqual([
            ["approvers_invalid", null, null],
          ]);
          expect(r.calls.append).toBe(0);
          expect(r.store.rows).toHaveLength(0);
        }
        // An honest list, but the approver signs in the refused type (embedding that key): refused, nothing written.
        expect(verifySshSignature(text, foreignSig(text, k), keyOf(BEN))).toBe(false);
        const r = deps({}, () => JSON.stringify(body({}, { a: foreignSig(text, k) })));
        expect((await serveRecordRetire(r.d)).status).toBe(403);
        expect(r.audits.map((a) => a.reason)).toEqual(["bad_signature"]);
        expect(r.calls.append).toBe(0);
      });
    });
  }
});

// ---- wiring: one append-only route, the shared token, the SQL only in the store ----------------------------------------

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "encore.gen" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith(".ts")) out.push(p);
  }
  return out;
}
const rel = (f: string) => relative(services, f).split("\\").join("/");

describe("wiring", () => {
  const guardSrc = readFileSync(join(here, "../modules/deploy/actions/deploy-guard.ts"), "utf8");
  const storeSrc = readFileSync(
    join(here, "../modules/deploy/functions/deploy-ledger-store.ts"),
    "utf8",
  );
  const rulesSrc = readFileSync(
    join(here, "../modules/deploy_retire/functions/deploy-retire.ts"),
    "utf8",
  );
  const migration = readFileSync(
    join(here, "..", "database", "migrations", "5_deploy_roll_retires.up.sql"),
    "utf8",
  );

  it("the retire list has one route, POST /internal/deploy/retires: token-only, sensitive, no change or removal", () => {
    const decls = [...guardSrc.matchAll(/api\.raw\(\s*\{([^}]*)\}/g)].map((m) => m[1] ?? "");
    const retires = decls.filter((d) => d.includes('path: "/internal/deploy/retires"'));
    expect(retires).toHaveLength(1);
    const d = retires[0] ?? "";
    expect(d).toMatch(/method: "POST"/);
    expect(d).toMatch(/expose: true/);
    expect(d).toMatch(/auth: false/);
    expect(d).toMatch(/sensitive: true/);
    expect(guardSrc).not.toMatch(/method: "(PUT|PATCH|DELETE)"/);
    const elsewhere = walk(services)
      .filter((f) => !f.endsWith(".test.ts") && !f.endsWith("deploy-guard.ts"))
      .filter((f) => /\/internal\/deploy\/retires/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(elsewhere).toEqual([
      "platform/config/src/modules/deploy_retire/functions/deploy-retire.ts",
    ]);
  });

  it("the route goes through the shared token check, this release's approver list and the server's own build", () => {
    expect(guardSrc).toMatch(
      /serveRecordRetire\(\{\s*header: req\.headers\[DEPLOY_GUARD_HEADER\],\s*configured: configuredToken\(\),/,
    );
    expect(guardSrc).toMatch(/approvers: RETIRE_APPROVERS,/);
    // The store writes both key materials, so the table can compare them.
    expect(storeSrc).toMatch(/\$\{r\.proposerKeyMaterial\}, \$\{r\.approverKeyMaterial\}/);
    expect(guardSrc).toMatch(/running: runningBuild\(\),\s*now: \(\) => Date\.now\(\),/);
    const serve = rulesSrc.slice(rulesSrc.indexOf("export async function serveRecordRetire("));
    expect(serve.indexOf("await tokenRefusal(d)")).toBeLessThan(
      serve.indexOf("await d.readBody()"),
    );
    // Self-approval is refused before the list or a signature is looked at; both signatures before the store.
    expect(serve.indexOf("s.proposer === s.approver")).toBeLessThan(
      serve.indexOf("approverTable("),
    );
    expect(serve.indexOf("s.approverSignature, approverKey")).toBeLessThan(
      serve.indexOf("await d.append("),
    );
  });

  it("the store binds a retire to an existing record of the environment and never changes or removes a row", () => {
    expect(storeSrc).not.toMatch(/\bUPDATE\b|\bDELETE\b|\bTRUNCATE\b|\bDROP\b|\bALTER\b/);
    const append = storeSrc.slice(storeSrc.indexOf("export async function appendRetire("));
    expect(append).toMatch(/inLedgerTx\("retire"/);
    expect(append).toMatch(
      /FROM deploy_rolls d\s+WHERE d\.id = \$\{r\.record\} AND d\.env = \$\{r\.env\} AND d\.digest = \$\{r\.recordDigest\}/,
    );
    expect(append).toMatch(/ON CONFLICT \(record_id\) DO NOTHING/);
  });

  it("migration 5: append-only for everyone, RLS enabled and forced, two people per retire, one retire per record", () => {
    expect(migration).toContain("ALTER TABLE deploy_roll_retires ENABLE ROW LEVEL SECURITY;");
    expect(migration).toContain("ALTER TABLE deploy_roll_retires FORCE ROW LEVEL SECURITY;");
    expect(migration).toMatch(/BEFORE UPDATE OR DELETE ON deploy_roll_retires\b/);
    expect(migration).toMatch(/BEFORE TRUNCATE ON deploy_roll_retires\b/);
    const policies = [...migration.matchAll(/CREATE POLICY \w+ ON (\w+) FOR (\w+)/g)].map(
      (m) => `${m[1]}:${m[2]}`,
    );
    // No policy admits a change or a removal, and the retire mode may read records but insert none.
    expect(policies.sort()).toEqual([
      "deploy_roll_retires:INSERT",
      "deploy_roll_retires:SELECT",
      "deploy_rolls:SELECT",
    ]);
    expect(migration).toMatch(
      /deploy_roll_retires_append ON deploy_roll_retires FOR INSERT\s+WITH CHECK \(current_setting\('app\.deploy_ledger', true\) = 'retire'\)/,
    );
    // Two people: two names, two fingerprints AND two key materials (r5: one key under two type prefixes is one key).
    expect(migration).toMatch(
      /CONSTRAINT deploy_roll_retires_two_people CHECK \(\s*proposer <> approver AND proposer_key <> approver_key AND proposer_key_material <> approver_key_material\s*\)/,
    );
    expect(migration).toContain("CONSTRAINT deploy_roll_retires_one_per_record UNIQUE (record_id)");
    // Bound to its record by the table too: the record's own id, environment and digest.
    expect(migration).toContain(
      "ALTER TABLE deploy_rolls ADD CONSTRAINT deploy_rolls_id_env_digest UNIQUE (id, env, digest);",
    );
    expect(migration).toMatch(
      /CONSTRAINT deploy_roll_retires_record FOREIGN KEY \(record_id, env, record_digest\)\s+REFERENCES deploy_rolls \(id, env, digest\)/,
    );
    // The only change to the ledger table is that key: no policy, trigger or column of migration 4 is touched.
    expect([...migration.matchAll(/ALTER TABLE deploy_rolls\b[^;]*;/g)].map((m) => m[0])).toEqual([
      "ALTER TABLE deploy_rolls ADD CONSTRAINT deploy_rolls_id_env_digest UNIQUE (id, env, digest);",
    ]);
    expect(migration).not.toMatch(/tenant_id|INSERT INTO/);
    // The number is explained: the next free one above both branches that want config 4.
    expect(migration).toMatch(/5 is the next free number above both/);
  });

  it("migration 4 is never edited for the retire list (old migrations never change)", () => {
    const four = readFileSync(
      join(here, "..", "database", "migrations", "4_deploy_roll_ledger.up.sql"),
      "utf8",
    );
    expect(four).not.toMatch(/retire/);
    expect(createHash("sha256").update(four).digest("hex")).toBe(FOUR_SHA256);
  });
});

/** The SHA-256 of migration 4 as round 3 landed it (f5efb14b27). */
const FOUR_SHA256 = "26eca7953b3027a67412af938b344effc0cf528551e7a5507fe5e411b1f8fa2c";
