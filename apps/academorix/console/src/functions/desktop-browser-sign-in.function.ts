/*
 * Sign-in for the desktop app through the system browser (backlog 3D.4): the rules both sides
 * share, with no imports so they are tested as they are (`scripts/__tests__/desktop-browser-sign-in.test.mjs`).
 *
 *   app      makes a `state` and a PKCE verifier (memory only) and asks the shell to open
 *            this build's console at /desktop/authorize?state=…&code_challenge=…&code_challenge_method=S256
 *   browser  signs in the normal way, shows which account continues, and on Continue gets a
 *            one-time code and opens academorix://auth/callback?code=…&state=… (the staging
 *            console opens the staging app's own scheme, academorix-staging://)
 *   app      the shell lets the callback through only for the `state` it sent; the page checks
 *            it again and exchanges code + verifier + state for its own session token
 *
 * The callback link carries a code, never a token. The code is useless without the verifier
 * and the state, which never leave the app.
 */

/** The console page (in the browser) that hands the sign-in back to the app. */
export const DESKTOP_AUTHORIZE_PATH = "/desktop/authorize";
/**
 * The one address the page ever sends a code to: this environment's app (`academorix`, or the
 * staging app's `academorix-staging`). Fixed by the build: nothing in a request changes it.
 */
export const desktopCallback = (scheme: "academorix" | "academorix-staging") =>
  `${scheme}://auth/callback`;
/**
 * The app scheme of the callback the server names when it mints (ACA-2854: identity binds every
 * code to its environment's address and answers it), or null when it names none or anything but
 * one of the two app callbacks. The page then opens that address, never one a request chose.
 */
export function callbackScheme(redirectUri: unknown): "academorix" | "academorix-staging" | null {
  if (redirectUri === desktopCallback("academorix")) return "academorix";
  if (redirectUri === desktopCallback("academorix-staging")) return "academorix-staging";
  return null;
}
/** How long the app waits for the browser to come back before giving up. */
export const BROWSER_SIGN_IN_TIMEOUT_MS = 10 * 60_000;

const STATE = /^[A-Za-z0-9_-]{16,64}$/;
/** A PKCE S256 challenge, a verifier made here, and the server's code: 32 bytes, base64url. */
const B64_32 = /^[A-Za-z0-9_-]{43}$/;

export interface DesktopAuthorizeRequest {
  state: string;
  codeChallenge: string;
}

/**
 * The app's request from the page's query string: exactly one `state`, one `code_challenge` and
 * `code_challenge_method=S256`, each well formed, and nothing else. Anything other is null.
 */
export function parseAuthorizeRequest(search: string): DesktopAuthorizeRequest | null {
  const q = new URLSearchParams(search);
  const keys = [...q.keys()];
  if (keys.length !== 3 || new Set(keys).size !== 3) return null;
  const state = q.get("state") ?? "";
  const codeChallenge = q.get("code_challenge") ?? "";
  if (q.get("code_challenge_method") !== "S256") return null;
  return STATE.test(state) && B64_32.test(codeChallenge) ? { state, codeChallenge } : null;
}

/** The page's own address for a request: where sign-in returns to (`safeNext` accepts it). */
export function authorizePath(req: DesktopAuthorizeRequest): string {
  return `${DESKTOP_AUTHORIZE_PATH}?state=${req.state}&code_challenge=${req.codeChallenge}&code_challenge_method=S256`;
}

/** Exactly what `authorizePath` builds; the only query a post-sign-in destination here may carry. */
export const DESKTOP_AUTHORIZE_NEXT =
  /^\/desktop\/authorize\?state=[A-Za-z0-9_-]{16,64}&code_challenge=[A-Za-z0-9_-]{43}&code_challenge_method=S256$/;

/** The link back to the app, or null when the code or state is not what the server makes. */
export function desktopCallbackUrl(
  input: { code: string; state: string },
  scheme: "academorix" | "academorix-staging",
): string | null {
  if (!B64_32.test(input.code) || !STATE.test(input.state)) return null;
  if (scheme !== "academorix" && scheme !== "academorix-staging") return null;
  return `${desktopCallback(scheme)}?code=${input.code}&state=${input.state}`;
}

/** What the page does about a refused Continue, from the identity client's error code. */
export type AuthorizeRefusal = "second_factor" | "sign_in_again" | "rate_limited" | "failed";

export function authorizeRefusal(error: unknown): AuthorizeRefusal {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "second_factor_required") return "second_factor";
  if (code === "unauthenticated") return "sign_in_again";
  if (code === "rate_limited") return "rate_limited";
  return "failed";
}

/** What the page shows. */
export type AuthorizeView =
  | "invalid"
  | "loading"
  | "sign_in"
  | "confirm"
  | "second_factor"
  | "sign_in_again"
  | "opened";

/**
 * The page's screen. Signed out goes to sign-in; signed in ALWAYS stops at "confirm": a code is
 * minted only after the person presses Continue, never on load (a link someone sent must not
 * sign an app in by itself).
 */
export function authorizeView(i: {
  request: DesktopAuthorizeRequest | null;
  status: "loading" | "signed_out" | "ready";
  phase: "idle" | "second_factor" | "sign_in_again" | "opened";
}): AuthorizeView {
  if (!i.request) return "invalid";
  if (i.phase === "opened") return "opened";
  if (i.status === "loading") return "loading";
  if (i.status === "signed_out") return "sign_in";
  if (i.phase === "second_factor") return "second_factor";
  if (i.phase === "sign_in_again") return "sign_in_again";
  return "confirm";
}

/** What the app keeps in memory between opening the browser and the callback. */
export interface Pkce {
  /** RFC 7636 code verifier: 32 random bytes, base64url. Never leaves the app. */
  verifier: string;
  /** base64url(SHA-256(verifier)). */
  challenge: string;
  /** Ties the callback to this attempt: 32 random bytes, base64url. */
  state: string;
}

interface WebCrypto {
  getRandomValues<T extends Uint8Array>(array: T): T;
  subtle: { digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer> };
}

const b64url = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** A fresh verifier, its S256 challenge and a state, from the platform's CSPRNG. */
export async function createPkce(
  crypto: WebCrypto = globalThis.crypto as unknown as WebCrypto,
): Promise<Pkce> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return {
    verifier,
    challenge: b64url(new Uint8Array(digest)),
    state: b64url(crypto.getRandomValues(new Uint8Array(32))),
  };
}

/** Whether two states are the same, without stopping at the first different character. */
export function sameState(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface BrowserSignInDeps {
  pkce(): Promise<Pkce>;
  /** Asks the shell to open this build's sign-in page (the shell picks the site). */
  open(input: { state: string; codeChallenge: string }): Promise<void>;
  /** Subscribes to the callback the shell lets through; resolves to the unsubscribe. */
  onCallback(handler: (cb: { code: string; state: string }) => void): Promise<() => void>;
  /** Trades code + verifier + state for the app's session (the token goes to the keychain). */
  exchange(input: { code: string; codeVerifier: string; state: string }): Promise<void>;
  timeoutMs?: number;
}

export type BrowserSignInResult =
  | { ok: true }
  /** Cancelled here, or the browser never came back. */
  | { ok: false; reason: "cancelled" | "timed_out" }
  /** The browser could not be opened, or the server refused the code. */
  | { ok: false; reason: "failed"; error: unknown };

/**
 * One sign-in attempt: listen, open the browser, wait for the callback of THIS attempt, exchange.
 * A callback with another state is ignored (a stale tab, another program's link) and the wait
 * goes on; the first matching one is used once. The verifier and state live only in this call.
 */
export async function signInWithBrowser(
  deps: BrowserSignInDeps,
  signal?: AbortSignal,
): Promise<BrowserSignInResult> {
  let stop: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    const pkce = await deps.pkce();
    return await new Promise<BrowserSignInResult>((resolve) => {
      if (signal?.aborted) return resolve({ ok: false, reason: "cancelled" });
      onAbort = () => resolve({ ok: false, reason: "cancelled" });
      signal?.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(
        () => resolve({ ok: false, reason: "timed_out" }),
        deps.timeoutMs ?? BROWSER_SIGN_IN_TIMEOUT_MS,
      );
      let used = false;
      deps
        .onCallback((cb) => {
          if (used || signal?.aborted || !sameState(cb.state, pkce.state)) return;
          used = true;
          deps.exchange({ code: cb.code, codeVerifier: pkce.verifier, state: pkce.state }).then(
            () => resolve({ ok: true }),
            (error: unknown) => resolve({ ok: false, reason: "failed", error }),
          );
        })
        .then((unlisten) => {
          stop = unlisten;
          // Listening first, so a fast callback can't be missed.
          return deps.open({ state: pkce.state, codeChallenge: pkce.challenge });
        })
        .catch((error: unknown) => resolve({ ok: false, reason: "failed", error }));
    });
  } catch (error) {
    return { ok: false, reason: "failed", error };
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    stop?.();
  }
}
