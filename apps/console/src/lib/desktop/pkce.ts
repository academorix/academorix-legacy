/*
 * PKCE for the desktop app's browser sign-in (docs/adr/0021). Pure: no imports, no storage, so the
 * Node test runner loads it as is. The verifier never leaves the app until the exchange; only its
 * SHA-256 (the challenge) travels through the browser. Mirrors `challengeOf` in
 * services/platform/identity/desktop-handoff.ts — keep the two in step.
 */

/** base64url, no padding. */
export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface Pkce {
  /** 43 characters of base64url: the secret half; kept in session storage, sent only to the exchange. */
  verifier: string;
  /** base64url(SHA-256(verifier)): travels in the browser URL. */
  challenge: string;
  /** Echoed back on the deep link: ties the callback to the sign-in this window started. */
  state: string;
}

/** The S256 challenge of a verifier. */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

/** A fresh verifier + challenge + state (32 random bytes each). */
export async function createPkce(): Promise<Pkce> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)));
  return { verifier, challenge: await challengeOf(verifier), state };
}

/** The page the system browser opens: the web console's desktop sign-in route. */
export function browserSignInUrl(
  consoleOrigin: string,
  p: Pick<Pkce, "challenge" | "state">,
): string {
  const url = new URL("/desktop/sign-in", consoleOrigin);
  url.searchParams.set("challenge", p.challenge);
  url.searchParams.set("state", p.state);
  return url.toString();
}

/** The deep link the browser page opens once it holds a code. */
export function authCallbackUrl(code: string, state: string): string {
  const url = new URL("academorix://auth/callback");
  url.searchParams.set("code", code);
  url.searchParams.set("state", state);
  return url.toString();
}

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;

/** What the web page reads from its own URL: a well-formed challenge and state, or null. */
export function readHandoffRequest(search: string): { challenge: string; state: string } | null {
  const q = new URLSearchParams(search);
  const challenge = q.get("challenge") ?? "";
  const state = q.get("state") ?? "";
  return CHALLENGE.test(challenge) && STATE.test(state) ? { challenge, state } : null;
}

/**
 * A short code both sides can show ("4821 7093") so the member confirms the browser page and the app
 * belong together. Without it, anyone could send a link carrying THEIR challenge and have a
 * member's session handed to THEIR app. Derived from the challenge; carries no secret
 * (the challenge is public, the verifier stays in the app).
 */
export async function verificationCode(challenge: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`desktop-verify:${challenge}`)),
  );
  const n = ((digest[0]! << 24) | (digest[1]! << 16) | (digest[2]! << 8) | digest[3]!) >>> 0;
  const digits = String(n % 100_000_000).padStart(8, "0");
  return `${digits.slice(0, 4)} ${digits.slice(4)}`;
}
