import {
  createHash,
  createSign,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";

import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { describe, expect, it } from "vitest";

import {
  bindingOptions,
  challengeDigest,
  clientDataOf,
  DEVICE_PROOF_REFUSED,
  deviceUserHandle,
  isDeviceProofPurpose,
  newBindingChallenge,
  originAllowed,
  proofRequestOptions,
  verifyBinding,
  verifyProof,
  type BoundCredential,
  type DeviceProofParty,
} from "../actions/device-proof";

/*
 * The device proof's verifier (ACA-810, ADR 0076), against a software platform authenticator built
 * here with node:crypto: a P-256 key, real authenticator data, real CBOR, real ES256 signatures. What
 * the library checks for a real phone it checks here; only the attestation is `none` (a browser's
 * usual answer), which must be stored as unverified.
 */

const PARTY: DeviceProofParty = {
  rpId: "academorix.com",
  rpName: "Academorix",
  nativeOrigins: ["https://academorix.com", "android:apk-key-hash:abc123"],
};
const WEB = "https://oversight.academorix.com";

const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString("base64url");
const sha256 = (b: Uint8Array | Buffer | string) => createHash("sha256").update(b).digest();

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

interface SoftKey {
  id: Buffer;
  privateKey: KeyObject;
  cose: Uint8Array;
}

function softKey(): SoftKey {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const cose = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, new Uint8Array(Buffer.from(jwk.x, "base64url"))],
      [-3, new Uint8Array(Buffer.from(jwk.y, "base64url"))],
    ]),
  );
  return { id: randomBytes(32), privateKey, cose };
}

const counterBytes = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

function clientData(type: string, challenge: string, origin: string): string {
  return b64u(Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })));
}

function register(
  key: SoftKey,
  challenge: string,
  opts: { origin?: string; rpId?: string; flags?: number } = {},
): RegistrationResponseJSON {
  const authData = Buffer.concat([
    sha256(opts.rpId ?? PARTY.rpId),
    Buffer.from([opts.flags ?? FLAG_UP | FLAG_UV | FLAG_AT]),
    counterBytes(0),
    Buffer.alloc(16), // aaguid
    Buffer.from([0, key.id.length]),
    key.id,
    Buffer.from(key.cose),
  ]);
  const attestationObject = isoCBOR.encode(
    new Map<string, string | Map<string, never> | Uint8Array>([
      ["fmt", "none"],
      ["attStmt", new Map<string, never>()],
      ["authData", new Uint8Array(authData)],
    ]),
  );
  return {
    id: b64u(key.id),
    rawId: b64u(key.id),
    type: "public-key",
    response: {
      clientDataJSON: clientData("webauthn.create", challenge, opts.origin ?? WEB),
      attestationObject: b64u(attestationObject),
      transports: ["internal"],
    },
    clientExtensionResults: {},
  };
}

function assert(
  key: SoftKey,
  challenge: string,
  opts: { origin?: string; counter?: number; flags?: number; signWith?: KeyObject } = {},
): AuthenticationResponseJSON {
  const authData = Buffer.concat([
    sha256(PARTY.rpId),
    Buffer.from([opts.flags ?? FLAG_UP | FLAG_UV]),
    counterBytes(opts.counter ?? 1),
  ]);
  const cdj = clientData("webauthn.get", challenge, opts.origin ?? WEB);
  const signer = createSign("SHA256");
  signer.update(Buffer.concat([authData, sha256(Buffer.from(cdj, "base64url"))]));
  const signature = signer.sign(opts.signWith ?? key.privateKey);
  return {
    id: b64u(key.id),
    rawId: b64u(key.id),
    type: "public-key",
    response: {
      clientDataJSON: cdj,
      authenticatorData: b64u(authData),
      signature: b64u(signature),
    },
    clientExtensionResults: {},
  };
}

const productChallenge = () => randomBytes(32).toString("base64url");

async function bound(key: SoftKey): Promise<BoundCredential> {
  const challenge = b64u(newBindingChallenge());
  const v = await verifyBinding({ party: PARTY, response: register(key, challenge), challenge });
  if (!v.ok) throw new Error("binding refused");
  return v.credential;
}

const stored = (c: BoundCredential) => ({
  credentialId: c.credentialId,
  publicKey: c.publicKey,
  counter: c.counter,
  transports: c.transports,
});

describe("device proof: origins and shapes", () => {
  it("accepts https pages on the RP id, the native origins, and localhost only locally", () => {
    expect(originAllowed(PARTY, "https://academorix.com")).toBe(true);
    expect(originAllowed(PARTY, WEB)).toBe(true);
    expect(originAllowed(PARTY, "android:apk-key-hash:abc123")).toBe(true);
    expect(originAllowed(PARTY, "http://oversight.academorix.com")).toBe(false);
    expect(originAllowed(PARTY, "https://academorix.com.evil.example")).toBe(false);
    expect(originAllowed(PARTY, "https://evilacademorix.com")).toBe(false);
    expect(originAllowed(PARTY, "android:apk-key-hash:other")).toBe(false);
    expect(originAllowed(PARTY, "http://localhost:8081")).toBe(false);
    const local = { ...PARTY, rpId: "localhost", nativeOrigins: [] };
    expect(originAllowed(local, "http://localhost:8081")).toBe(true);
    expect(originAllowed(local, "http://127.0.0.1:8081")).toBe(false);
  });

  it("reads the ceremony's origin and challenge, and refuses the other ceremony", () => {
    const cdj = clientData("webauthn.get", "abc", WEB);
    expect(clientDataOf(cdj, "webauthn.get")).toEqual({ origin: WEB, challenge: "abc" });
    expect(clientDataOf(cdj, "webauthn.create")).toBeNull();
    expect(clientDataOf("not json", "webauthn.get")).toBeNull();
  });

  it("knows only its two purposes", () => {
    expect(isDeviceProofPurpose("oversight")).toBe(true);
    expect(isDeviceProofPurpose("workforce")).toBe(true);
    expect(isDeviceProofPurpose("sign_in")).toBe(false);
  });

  it("keeps a challenge's digest, never the challenge", () => {
    const c = productChallenge();
    expect(challengeDigest(c)).toMatch(/^[0-9a-f]{64}$/);
    expect(challengeDigest(c)).not.toContain(c);
  });

  it("gives a device key its own user handle per person and purpose", () => {
    const a = b64u(deviceUserHandle("u1", "oversight"));
    expect(a).toBe(b64u(deviceUserHandle("u1", "oversight")));
    expect(a).not.toBe(b64u(deviceUserHandle("u1", "workforce")));
    expect(a).not.toBe(b64u(deviceUserHandle("u2", "oversight")));
  });
});

describe("device proof: binding", () => {
  it("asks for a platform authenticator, user verification and the attestation", async () => {
    const challenge = newBindingChallenge();
    const o = await bindingOptions({
      party: PARTY,
      userId: "u1",
      purpose: "oversight",
      userName: "official@example.test",
      challenge,
      exclude: [{ credentialId: "abcdefghijklmnopqrstuv", transports: ["internal"] }],
    });
    expect(o.challenge).toBe(b64u(challenge));
    expect(o.rp.id).toBe("academorix.com");
    expect(o.user.id).toBe(b64u(deviceUserHandle("u1", "oversight")));
    expect(o.attestation).toBe("direct");
    expect(o.authenticatorSelection?.authenticatorAttachment).toBe("platform");
    expect(o.authenticatorSelection?.userVerification).toBe("required");
    expect(o.pubKeyCredParams.map((p) => p.alg).sort()).toEqual([-257, -7]);
    expect(o.excludeCredentials?.[0]?.id).toBe("abcdefghijklmnopqrstuv");
  });

  it("binds a key and records a `none` attestation as unverified", async () => {
    const key = softKey();
    const c = await bound(key);
    expect(c.credentialId).toBe(b64u(key.id));
    expect(c.attestationFormat).toBe("none");
    expect(c.attestationVerified).toBe(false);
    expect(c.origin).toBe(WEB);
    expect(c.counter).toBe(0);
    expect(c.transports).toEqual(["internal"]);
  });

  it("binds from the phone app's native origin", async () => {
    const key = softKey();
    const challenge = b64u(newBindingChallenge());
    const v = await verifyBinding({
      party: PARTY,
      response: register(key, challenge, { origin: "android:apk-key-hash:abc123" }),
      challenge,
    });
    expect(v.ok).toBe(true);
  });

  it("refuses another challenge, a foreign origin, another RP and a person not verified", async () => {
    const key = softKey();
    const challenge = b64u(newBindingChallenge());
    const cases: RegistrationResponseJSON[] = [
      register(key, b64u(newBindingChallenge())),
      register(key, challenge, { origin: "https://evil.example" }),
      register(key, challenge, { rpId: "evil.example" }),
      register(key, challenge, { flags: FLAG_UP | FLAG_AT }),
    ];
    for (const response of cases)
      expect(await verifyBinding({ party: PARTY, response, challenge })).toEqual({
        ok: false,
        refusal: DEVICE_PROOF_REFUSED,
      });
  });
});

describe("device proof: the signed challenge", () => {
  it("builds request options for the person's keys only, verification required", () => {
    const c = productChallenge();
    const o = proofRequestOptions({
      party: PARTY,
      challenge: c,
      keys: [{ credentialId: "abcdefghijklmnopqrstuv", transports: ["internal"] }],
    });
    expect(o.challenge).toBe(c);
    expect(o.userVerification).toBe("required");
    expect(o.allowCredentials?.map((k) => k.id)).toEqual(["abcdefghijklmnopqrstuv"]);
  });

  it("verifies an assertion over the product's challenge and moves the counter", async () => {
    const key = softKey();
    const c = await bound(key);
    const challenge = productChallenge();
    const v = await verifyProof({
      party: PARTY,
      response: assert(key, challenge, { counter: 7 }),
      challenge,
      key: stored(c),
    });
    expect(v).toEqual({ ok: true, credentialId: c.credentialId, newCounter: 7, origin: WEB });
  });

  it("accepts a platform that always reports counter 0", async () => {
    const key = softKey();
    const c = await bound(key);
    const challenge = productChallenge();
    const v = await verifyProof({
      party: PARTY,
      response: assert(key, challenge, { counter: 0 }),
      challenge,
      key: stored(c),
    });
    expect(v.ok).toBe(true);
  });

  it("refuses with one word: another challenge, another key, a stale counter, no verification, a bad signature, a foreign origin, no key", async () => {
    const key = softKey();
    const other = softKey();
    const c = await bound(key);
    const challenge = productChallenge();
    const refusedAs = { ok: false, refusal: DEVICE_PROOF_REFUSED };
    const run = (
      response: AuthenticationResponseJSON,
      k = stored(c) as ReturnType<typeof stored> | null,
    ) => verifyProof({ party: PARTY, response, challenge, key: k });

    expect(await run(assert(key, productChallenge()))).toEqual(refusedAs);
    expect(await run(assert(other, challenge))).toEqual(refusedAs);
    expect(await run(assert(key, challenge, { counter: 3 }), { ...stored(c), counter: 5 })).toEqual(
      refusedAs,
    );
    expect(await run(assert(key, challenge, { flags: FLAG_UP }))).toEqual(refusedAs);
    expect(await run(assert(key, challenge, { signWith: other.privateKey }))).toEqual(refusedAs);
    expect(await run(assert(key, challenge, { origin: "https://evil.example" }))).toEqual(
      refusedAs,
    );
    expect(await run(assert(key, challenge), null)).toEqual(refusedAs);
  });
});
