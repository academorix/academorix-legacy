// PKCE (RFC 7636, S256), the state and the page to land on, for the sign-in round trip. The Worker
// owns all of it: the page only links to `/auth/start`, and the verifier never reaches page script.

const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export const randomUrl = (bytes: number): string =>
  b64url(crypto.getRandomValues(new Uint8Array(bytes)));

/** base64url(sha256(verifier)). */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

/**
 * A path of this host to open after signing in. Anything else is `/`: no other origin, no
 * protocol-relative `//x`, no backslash, no whitespace or control character, nothing on the
 * Worker's own `/auth/` and `/api/` routes (a sign-in must never land on a proxy call).
 */
export function safePath(next: string | null | undefined): string {
  return typeof next === "string" &&
    next.length <= 512 &&
    /^\/(?![/\\])[^\s\\]*$/.test(next) &&
    !/^\/(auth|api)(\/|$|\?)/.test(next) &&
    ![...next].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)
    ? next
    : "/";
}

export interface PkceState {
  state: string;
  verifier: string;
  next: string;
}

/** The cookie value. `.` separates the parts: none can hold one (base64url, and the path is encoded). */
export const packPkce = (p: PkceState): string =>
  `${p.state}.${p.verifier}.${encodeURIComponent(p.next).replace(/\./g, "%2E")}`;

export function unpackPkce(value: string | null): PkceState | null {
  const [state, verifier, rawNext, ...extra] = (value ?? "").split(".");
  if (extra.length || !state || !verifier) return null;
  if (!/^[\w-]{16,128}$/.test(state) || !/^[\w-]{43,128}$/.test(verifier)) return null;
  let next = "/";
  try {
    next = safePath(decodeURIComponent(rawNext ?? ""));
  } catch {
    // a mangled cookie lands on the start page
  }
  return { state, verifier, next };
}
