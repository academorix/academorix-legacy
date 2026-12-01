import { randomBytes } from "node:crypto";

import { secret } from "encore.dev/config";
import {
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  importJWK,
  jwtVerify,
  SignJWT,
  type JWK,
} from "jose";

import { readAppSecret } from "../../../../../../../platform/service-kit/secrets";
import { isLocal } from "../../services/secrets.service";
import {
  accessTokenClaims,
  ACCESS_TOKEN_TTL_S,
  signingKeyPlan,
  type AccessTokenClaims,
  type Ed25519PrivateJwk,
} from "./rules";

/*
 * The access tokens' signing keys (ACA-2714). Names only: the owner sets each value in Infisical
 * (`/services/backend`), as an Ed25519 private JWK (`{"kty":"OKP","crv":"Ed25519","d":…,"x":…}`):
 *
 *   OAuthSigningKey          signs every new access token
 *   OAuthSigningKeyPrevious  optional: the key before a rotation, still accepted and published
 *                            until the last token it signed has expired (10 minutes)
 *
 * Read only through `readAppSecret` (lib/secrets.ts). Local runs and `encore test` use a key made
 * in memory at first use (tokens end with the process); anywhere else an unset or malformed key
 * means the server answers "temporarily unavailable" and issues nothing (fail closed). "Unset"
 * includes the reserved value `unset` (ACA-2736): a previous key reading it means there is none
 * (rules.ts `signingKeyPlan`). A token is never logged.
 */

const oauthSigningKey = secret("OAuthSigningKey");
const oauthSigningKeyPrevious = secret("OAuthSigningKeyPrevious");

type SignKey = Awaited<ReturnType<typeof importJWK>>;

interface KeySet {
  current: { kid: string; key: SignKey };
  verify: Map<string, SignKey>;
  publicJwks: JWK[];
}

async function fromJwk(jwk: Ed25519PrivateJwk) {
  const publicJwk: JWK = { kty: "OKP", crv: "Ed25519", x: jwk.x };
  const kid = jwk.kid ?? (await calculateJwkThumbprint(publicJwk));
  const key = await importJWK({ kty: "OKP", crv: "Ed25519", d: jwk.d, x: jwk.x }, "EdDSA");
  const verifyKey = await importJWK(publicJwk, "EdDSA");
  return { kid, key, verifyKey, publicJwk: { ...publicJwk, kid, alg: "EdDSA", use: "sig" } };
}

let cached: { set: KeySet | null } | null = null;

async function load(): Promise<KeySet | null> {
  const plan = signingKeyPlan({
    current: readAppSecret(oauthSigningKey),
    previous: readAppSecret(oauthSigningKeyPrevious),
    local: isLocal(),
  });
  if (plan.kind === "configured") {
    const { current, previous } = plan;
    const c = await fromJwk(current);
    const set: KeySet = {
      current: { kid: c.kid, key: c.key },
      verify: new Map([[c.kid, c.verifyKey]]),
      publicJwks: [c.publicJwk],
    };
    if (previous) {
      const p = await fromJwk(previous);
      if (p.kid !== c.kid) {
        set.verify.set(p.kid, p.verifyKey);
        set.publicJwks.push(p.publicJwk);
      }
    }
    return set;
  }
  if (plan.kind === "unavailable") return null;
  // Local runs and tests: a key of this process only.
  const pair = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
  const pub = await exportJWK(pair.publicKey);
  const kid = `local-${randomBytes(6).toString("hex")}`;
  return {
    current: { kid, key: pair.privateKey },
    verify: new Map([[kid, pair.publicKey]]),
    publicJwks: [{ ...pub, kid, alg: "EdDSA", use: "sig" }],
  };
}

async function keys(): Promise<KeySet | null> {
  if (!cached) cached = { set: await load() };
  return cached.set;
}

/** Whether the server can sign tokens at all (a key is set, or this is a local run or a test). */
export async function signingReady(): Promise<boolean> {
  return (await keys()) !== null;
}

/** The public keys, for `/oauth/jwks`. */
export async function publicJwks(): Promise<{ keys: JWK[] }> {
  return { keys: (await keys())?.publicJwks ?? [] };
}

/**
 * Signs one access token (RFC 9068 `at+jwt`); null when no key is available. `ttlS` may only
 * shorten the 10 minutes (the academy's idle timeout or the grant's end, ACA-2715), never lengthen
 * them, and never below a second.
 */
export async function signAccessToken(
  claims: Omit<AccessTokenClaims, "iat" | "exp">,
  now: Date,
  ttlS: number = ACCESS_TOKEN_TTL_S,
): Promise<{ token: string; expiresAt: Date } | null> {
  const set = await keys();
  if (!set) return null;
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + Math.max(1, Math.min(ACCESS_TOKEN_TTL_S, Math.floor(ttlS)));
  const token = await new SignJWT({
    client_id: claims.client_id,
    scope: claims.scope,
    tid: claims.tid,
    gid: claims.gid,
  })
    .setProtectedHeader({ alg: "EdDSA", kid: set.current.kid, typ: "at+jwt" })
    .setIssuer(claims.iss)
    .setSubject(claims.sub)
    .setAudience(claims.aud)
    .setJti(claims.jti)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(set.current.key);
  return { token, expiresAt: new Date(exp * 1000) };
}

/**
 * Verifies an access token's signature, type, issuer and expiry; the audience is the caller's to
 * check (`audienceMatches`), and the grant's standing too (introspect.ts). Null for anything else.
 */
export async function verifyAccessToken(
  token: string,
  issuer: string,
): Promise<AccessTokenClaims | null> {
  const set = await keys();
  if (!set || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(
      token,
      async (header) => {
        const k = header.kid ? set.verify.get(header.kid) : undefined;
        if (!k) throw new Error("unknown key");
        return k;
      },
      { issuer, typ: "at+jwt", algorithms: ["EdDSA"] },
    );
    return accessTokenClaims(payload);
  } catch {
    return null;
  }
}

/** Tests only: forget the loaded keys (a test that changes the environment starts again). */
export function resetSigningKeysForTests(): void {
  cached = null;
}
