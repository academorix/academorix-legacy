import { importJWK, jwtVerify, type JWTPayload } from "jose";

type VerifyKey = Awaited<ReturnType<typeof importJWK>>;

import { envConfig } from "#lib/env-config";
import { db } from "../../../infra/database";

/*
 * JWT verification for mobile / M2M callers, against the public keys Better Auth's jwt plugin
 * publishes (the `jwks` table, also served at /auth/jwks). Keys are cached in-process for a
 * few minutes, so a request carrying a JWT needs no session lookup (a rotated one, `rot`, has its
 * family checked at most every 30 seconds: refresh-token-store.ts `familyLiveForSession`).
 */

export interface AccessClaims extends JWTPayload {
  sub: string;
  name?: string;
  personId?: string | null;
  activeTenantId?: string | null;
  /** The Better Auth session the token was minted from. */
  sid?: string;
  /** Set when the JWT was minted from an Impersonation Session (spec 046). */
  impersonationId?: string | null;
  /** The second factor the session's sign-in completed (identity/second-factor.ts). */
  secondFactor?: string | null;
  /** ACA-2769: when the session last proved that factor (ISO), as on the session row at mint time. */
  secondFactorAt?: string | null;
  /**
   * ACA-2783: minted for a refresh-bound session (a bearer app's family, refresh-tokens.ts). The
   * authHandler then checks the family is still live, and /auth/* routes accept it in place of the
   * session token (api.ts).
   */
  rot?: boolean;
}

let cache: { at: number; keys: Map<string, { key: VerifyKey; alg: string }> } | null = null;
const TTL_MS = 5 * 60 * 1000;

async function keys() {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.keys;
  const rows = await db.query<{ id: string; publicKey: string; alg: string | null }>`
    SELECT id, "publicKey", alg FROM jwks`;
  const out = new Map<string, { key: VerifyKey; alg: string }>();
  for await (const r of rows) {
    const jwk = JSON.parse(r.publicKey) as { alg?: string; crv?: string };
    const alg = r.alg ?? jwk.alg ?? "EdDSA";
    out.set(r.id, { key: await importJWK(jwk, alg), alg });
  }
  cache = { at: Date.now(), keys: out };
  return out;
}

export async function verifyAccessJwt(token: string): Promise<AccessClaims | null> {
  try {
    const [h] = token.split(".");
    const header = JSON.parse(Buffer.from(h!, "base64url").toString()) as { kid?: string };
    if (!header.kid) return null;
    let k = (await keys()).get(header.kid);
    if (!k) {
      cache = null; // a rotated key: refresh once
      k = (await keys()).get(header.kid);
    }
    if (!k) return null;
    const origin = envConfig().apiBaseUrl;
    const { payload } = await jwtVerify(token, k.key, {
      issuer: origin,
      audience: origin,
      algorithms: [k.alg],
    });
    return typeof payload.sub === "string" ? (payload as AccessClaims) : null;
  } catch {
    return null;
  }
}
