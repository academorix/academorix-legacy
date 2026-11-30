/*
 * Signing in to an authority's host (spec 7.8.2). An official never types anything on the
 * authority's host: the browser is sent to the Academorix sign-in host (`auth.`), which shows the
 * authority's branded page (`getSignInContext`), asks for single sign-on or a passkey and a second
 * factor, and comes back to the host with a one-time code that the host's Worker exchanges for its
 * own host-only session cookie (`POST /identity/realm-host/exchange`). This file builds the first
 * hop: the `auth.` address with `return`, `state` and the PKCE `code_challenge` (RFC 7636, S256).
 *
 * The Oversight app does not call this: its Worker owns the round trip (`apps/oversight/oversight/src/worker/auth.ts`:
 * `/auth/start` keeps the verifier in a host-only cookie and builds the same address), so a verifier
 * never reaches page script. It stays for a host with no Worker, and as the one description of the
 * address's shape the Worker's tests are held to.
 *
 * Pure and dependency-free: the random bytes come from an argument (a test passes fixed ones; the
 * default is `crypto.getRandomValues`), the hash is the package's own SHA-256. The code verifier is
 * returned to the caller and goes no further than the party that finishes the round trip (the
 * host's Worker keeps it in a short-lived host-only cookie, as the console's custom-host Worker
 * does): the page itself never sends a verifier anywhere.
 */
import type { SignInRedirect, SignInRedirectInput } from "../contracts/auth";
import { sha256Hex } from "../core/sha256";

/** The standard's bounds: a verifier is 43 to 128 characters; 32 random bytes make 43. */
export const CODE_VERIFIER_BYTES = 32;
export const STATE_BYTES = 24;

/**
 * The page of the sign-in host that takes `return`, `state` and `code_challenge`: the console's
 * `/custom-host` (apps/academorix/console `CustomHostPage`, `AUTH_PATHS` in its Worker). The sign-in session's plan
 * calls the flow "realm host", but no `/realm-host` page exists: only the API's `/identity/realm-host/*`
 * endpoints carry that name.
 */
export const REALM_HOST_PATH = "/custom-host";

export type RandomBytes = (length: number) => Uint8Array;

export const defaultRandomBytes: RandomBytes = (length) =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** base64url without padding (RFC 4648 section 5), the encoding PKCE uses. */
export function base64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += ALPHABET[a >> 2]!;
    out += ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    if (b !== undefined) out += ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    if (c !== undefined) out += ALPHABET[c & 63]!;
  }
  return out;
}

const hexToBytes = (hex: string): Uint8Array => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};

/** A new code verifier: 43 base64url characters. */
export const createCodeVerifier = (random: RandomBytes = defaultRandomBytes): string =>
  base64Url(random(CODE_VERIFIER_BYTES));

/** A new `state`: 32 base64url characters. */
export const createState = (random: RandomBytes = defaultRandomBytes): string =>
  base64Url(random(STATE_BYTES));

/** `S256`: base64url(sha256(ascii verifier)). */
export const codeChallengeOf = (verifier: string): string =>
  base64Url(hexToBytes(sha256Hex(new TextEncoder().encode(verifier))));

/** A path of the host to open after signing in; anything else is `/`. Same rule as the server's. */
export function safeReturnPath(value: string | undefined): string {
  return typeof value === "string" &&
    value.length <= 512 &&
    /^\/(?![/\\])[^\s\\]*$/.test(value) &&
    !value.startsWith("/auth/")
    ? value
    : "/";
}

export interface SignInRedirectOptions {
  /** The sign-in host's origin. Default `https://auth.academorix.com`. */
  authOrigin?: string;
  /** Random bytes. Default `crypto.getRandomValues`. */
  random?: RandomBytes;
}

export const DEFAULT_AUTH_ORIGIN = "https://auth.academorix.com";

/** A host name as the server compares it: lower case, no port, no trailing dot. */
export const cleanHost = (host: string): string =>
  host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

/** The `auth.` address that starts a sign-in for `host`. */
export function buildSignInRedirect(
  input: SignInRedirectInput,
  options: SignInRedirectOptions = {},
): SignInRedirect {
  const host = cleanHost(input.host);
  if (!host || !/^[a-z0-9.-]+$/.test(host)) throw new TypeError("buildSignInRedirect: no host");
  const random = options.random ?? defaultRandomBytes;
  const codeVerifier = createCodeVerifier(random);
  const state = createState(random);
  const query = new URLSearchParams({
    return: host,
    state,
    code_challenge: codeChallengeOf(codeVerifier),
    code_challenge_method: "S256",
  });
  const origin = (options.authOrigin ?? DEFAULT_AUTH_ORIGIN).replace(/\/+$/, "");
  return {
    url: `${origin}${REALM_HOST_PATH}?${query.toString()}`,
    state,
    codeVerifier,
    returnTo: safeReturnPath(input.returnTo),
  };
}
