/**
 * PKCE (RFC 7636, S256) and `state` helpers for the Footbar authorization-code
 * flow. The verifier is created and kept **server-side** next to the state (the
 * backend callback exchanges the code, so the client never needs it).
 */

export const FOOTBAR_BASE_URL = "https://api.footbar.com";

const UNRESERVED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

type RandomFill = (bytes: Uint8Array) => Uint8Array;
type Sha256 = (data: Uint8Array) => Promise<ArrayBuffer | Uint8Array>;

/** The WebCrypto surface used here (structural, so no DOM lib is needed — Node has it too). */
interface WebCryptoLike {
  getRandomValues?(b: Uint8Array): Uint8Array;
  subtle?: { digest(alg: string, data: Uint8Array): Promise<ArrayBuffer> };
}

const defaultRandom: RandomFill = (b) => {
  const c = (globalThis as { crypto?: WebCryptoLike }).crypto;
  if (!c?.getRandomValues) throw new Error("No secure random source: pass `random`");
  c.getRandomValues(b);
  return b;
};

const defaultSha256: Sha256 = async (d) => {
  const c = (globalThis as { crypto?: WebCryptoLike }).crypto;
  if (!c?.subtle) throw new Error("No WebCrypto subtle: pass `sha256`");
  return c.subtle.digest("SHA-256", d);
};

export function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A 64-char verifier from the RFC's unreserved alphabet (43–128 allowed). */
export function createCodeVerifier(length = 64, random: RandomFill = defaultRandom): string {
  if (length < 43 || length > 128) throw new RangeError("PKCE verifier length must be 43–128");
  const bytes = random(new Uint8Array(length));
  let out = "";
  // 66 symbols; rejection-free modulo bias is negligible for 256 % 66, but avoid it anyway.
  for (const b of bytes) out += UNRESERVED[b % UNRESERVED.length];
  return out;
}

/** BASE64URL(SHA256(verifier)) without padding. */
export async function codeChallengeS256(
  verifier: string,
  sha256: Sha256 = defaultSha256,
): Promise<string> {
  const digest = await sha256(new TextEncoder().encode(verifier));
  return base64Url(digest instanceof Uint8Array ? digest : new Uint8Array(digest));
}

/** An opaque, unguessable `state` (32 random bytes, base64url). */
export function createState(random: RandomFill = defaultRandom): string {
  return base64Url(random(new Uint8Array(32)));
}

/** Constant-time string comparison for the returned `state`. */
export function statesMatch(expected: string, received: string | null | undefined): boolean {
  if (typeof received !== "string" || received.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ received.charCodeAt(i);
  return diff === 0;
}

export interface AuthorizeUrlInput {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scope?: "read" | "read_from_trackers";
  baseUrl?: string;
}

/** `https://api.footbar.com/oauth/authorize/?response_type=code&…&code_challenge_method=S256`. */
export function buildAuthorizeUrl(i: AuthorizeUrlInput): string {
  const u = new URL("/oauth/authorize/", i.baseUrl ?? FOOTBAR_BASE_URL);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", i.clientId);
  u.searchParams.set("redirect_uri", i.redirectUri);
  u.searchParams.set("code_challenge", i.codeChallenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("state", i.state);
  if (i.scope) u.searchParams.set("scope", i.scope);
  return u.toString();
}

export interface PkceStart {
  url: string;
  state: string;
  codeVerifier: string;
}

/** Everything a connect needs: store `{state, codeVerifier}` server-side, send the user to `url`. */
export async function startAuthorization(
  i: Omit<AuthorizeUrlInput, "codeChallenge" | "state">,
  deps: { random?: RandomFill; sha256?: Sha256 } = {},
): Promise<PkceStart> {
  const codeVerifier = createCodeVerifier(64, deps.random);
  const state = createState(deps.random);
  const codeChallenge = await codeChallengeS256(codeVerifier, deps.sha256);
  return { url: buildAuthorizeUrl({ ...i, codeChallenge, state }), state, codeVerifier };
}
