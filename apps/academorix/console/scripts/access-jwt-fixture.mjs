/* Test fixture for the Worker's Access token check (src/worker/access-jwt.ts): a throwaway RSA key pair
 * made in the test run (never a real key, nothing committed), its public half served as a team's
 * /cdn-cgi/access/certs, and a signer for Access-shaped tokens. Used by access-jwt.test.mjs and
 * dev-tools-proxy.test.mjs. */

export const TEAM_DOMAIN = "academorix-test.cloudflareaccess.com";
export const ISSUER = `https://${TEAM_DOMAIN}`;
export const CERTS_URL = `${ISSUER}/cdn-cgi/access/certs`;
export const AUD = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
export const ACCESS = { teamDomain: TEAM_DOMAIN, aud: AUD };

const RSA = {
  name: "RSASSA-PKCS1-v1_5",
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: "SHA-256",
};

/** A fresh RS256 key pair (test only). */
export const newKeyPair = () => crypto.subtle.generateKey(RSA, true, ["sign", "verify"]);

export const pair = await newKeyPair();
export const otherPair = await newKeyPair();
const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);

/** The JWKS the team "publishes": the test key under `kid` k1. */
export const jwks = () => ({
  keys: [{ kid: "k1", kty: "RSA", alg: "RS256", use: "sig", n: publicJwk.n, e: publicJwk.e }],
});

export const b64url = (v) =>
  Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

/** Claims of a valid token at `nowSec` (overridable). */
export const claims = (nowSec, over = {}) => ({
  iss: ISSUER,
  aud: [AUD],
  sub: "u-1",
  email: "dev@figentra.com",
  iat: nowSec - 10,
  nbf: nowSec - 10,
  exp: nowSec + 600,
  ...over,
});

/** An RS256-signed token (or any header; `key` defaults to the published test key). */
export async function sign(payload, { kid = "k1", alg = "RS256", key = pair.privateKey } = {}) {
  const head = b64url({ alg, kid, typ: "JWT" });
  const body = b64url(payload);
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${Buffer.from(sig).toString("base64url")}`;
}

/** A valid token for now. */
export const validToken = (over = {}) => sign(claims(Math.floor(Date.now() / 1000), over));
