import { sign } from "node:crypto";

/** Apple caps a client-secret JWT at 6 months (15 777 000 s); mint well inside it. */
export const APPLE_CLIENT_SECRET_TTL_S = 150 * 24 * 60 * 60;

export interface AppleSignInKey {
  /** Apple Developer Team ID (`iss`). */
  teamId: string;
  /** The Sign in with Apple key's id (`kid`). */
  keyId: string;
  /** The .p8 file's PEM contents (EC P-256 private key). */
  privateKey: string;
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

/**
 * The Sign in with Apple client secret: an ES256 JWT signed with the .p8 key, minted in code so
 * nobody re-generates it by hand every 6 months. `clientId` is the Services ID (`sub`).
 */
export function mintAppleClientSecret(
  key: AppleSignInKey,
  clientId: string,
  nowS = Math.floor(Date.now() / 1000),
): string {
  const header = b64url(JSON.stringify({ alg: "ES256", kid: key.keyId, typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({
      iss: key.teamId,
      iat: nowS,
      exp: nowS + APPLE_CLIENT_SECRET_TTL_S,
      aud: "https://appleid.apple.com",
      sub: clientId,
    }),
  );
  // JWS ES256 wants the raw r||s signature, not DER.
  const sig = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: key.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64url(sig)}`;
}
