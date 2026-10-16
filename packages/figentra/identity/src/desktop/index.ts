import { createBetterAuthIdentityClient } from "../better-auth/client";
import type { IdentityClient, TokenStore } from "../core/client";
import { IdentityError } from "../core/errors";

/*
 * @academorix/identity/desktop — the Tauri desktop console (backlog 3D.4).
 *
 * The session in the desktop shell is a Better Auth BEARER token kept in the OS keychain (Rust
 * commands, `apps/console/src-tauri/src/auth.rs`), never a cookie: the webview is served from
 * `tauri://localhost`, so a cookie for the API origin is third-party and unreliable, and the
 * keychain is the one store the webview's own JavaScript cannot read.
 *
 * Sign-in runs in the SYSTEM browser (passkeys, OAuth and SSO differ per webview — WKWebView,
 * WebView2, WebKitGTK — and often fail in one), and comes back through a deep link:
 *
 *   desktop          createPkce()                       verifier stays in memory
 *   desktop → OS     authorizeUrl(consoleOrigin, …)     opens /desktop/authorize in the browser
 *   browser          signs in (any method), then        POST /identity/desktop/handoff  (cookie)
 *                    redirects to callbackUrl(…)        → one-time code, 60 s
 *   OS → desktop     academorix://auth/callback?code=…&state=…
 *   desktop          parseCallback → state must match   POST /identity/desktop/exchange
 *                    code + verifier                    → the desktop's own session token
 *
 * The deep link carries a code, never a token, and the code is useless without the PKCE verifier
 * (RFC 7636 S256) that never left the app: another program that registered the same scheme
 * gains nothing. `state` ties the callback to the attempt this window started.
 */

/** The deep link the browser returns to. */
export const DESKTOP_CALLBACK_URL = "academorix://auth/callback";
/** The console route (in the system browser) that signs in and hands the result back. */
export const DESKTOP_AUTHORIZE_PATH = "/desktop/authorize";

const b64url = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return globalThis.btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** What the desktop app keeps in memory between opening the browser and the callback. */
export interface Pkce {
  /** RFC 7636 code verifier: 43 characters from 32 random bytes. Never leaves the app. */
  verifier: string;
  /** base64url(SHA-256(verifier)): what the browser side hands to the server. */
  challenge: string;
  /** Ties the callback to this attempt. */
  state: string;
}

/** A fresh verifier + S256 challenge + state. `crypto` is WebCrypto (injected in tests). */
export async function createPkce(crypto: Crypto = globalThis.crypto): Promise<Pkce> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return {
    verifier,
    challenge: b64url(new Uint8Array(digest)),
    state: b64url(crypto.getRandomValues(new Uint8Array(16))),
  };
}

/** The 43-character base64url shapes the server accepts. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,64}$/;
const CODE = /^[A-Za-z0-9_-]{43}$/;

/** The system-browser URL that starts a desktop sign-in. */
export function authorizeUrl(consoleOrigin: string, p: Pick<Pkce, "challenge" | "state">): string {
  const u = new URL(DESKTOP_AUTHORIZE_PATH, consoleOrigin);
  u.searchParams.set("challenge", p.challenge);
  u.searchParams.set("state", p.state);
  return u.toString();
}

/** What the browser page reads from its own URL; null unless both values are well-formed. */
export function parseAuthorizeParams(search: string): { challenge: string; state: string } | null {
  const q = new URLSearchParams(search);
  const challenge = q.get("challenge") ?? "";
  const state = q.get("state") ?? "";
  return CHALLENGE.test(challenge) && STATE.test(state) ? { challenge, state } : null;
}

/** The deep link the browser page navigates to once it holds the code. */
export function callbackUrl(p: { code: string; state: string }): string {
  return `${DESKTOP_CALLBACK_URL}?code=${encodeURIComponent(p.code)}&state=${encodeURIComponent(p.state)}`;
}

/** `{ code, state }` from the callback deep link; null for anything else or a malformed value. */
export function parseCallback(url: string): { code: string; state: string } | null {
  if (!url.startsWith(`${DESKTOP_CALLBACK_URL}?`)) return null;
  const q = new URLSearchParams(url.slice(DESKTOP_CALLBACK_URL.length + 1));
  const code = q.get("code") ?? "";
  const state = q.get("state") ?? "";
  return CODE.test(code) && STATE.test(state) ? { code, state } : null;
}

/** The two identity calls of the handoff, over the API origin. */
export interface DesktopHandoff {
  /**
   * Browser side, signed in with the cookie session: trade the PKCE challenge for a one-time
   * code. Resolves with `unauthenticated` when the browser has no session.
   */
  issue(challenge: string): Promise<string>;
  /** Desktop side: the code + verifier for this app's own session token (nothing is stored). */
  exchange(input: { code: string; verifier: string }): Promise<string>;
}

export function createDesktopHandoff(opts: {
  /** The Encore API origin (`https://api.academorix.com`). */
  apiBaseURL: string;
  fetch?: typeof fetch;
}): DesktopHandoff {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const base = opts.apiBaseURL.replace(/\/$/, "");

  async function post<T>(path: string, body: unknown, credentials: RequestCredentials): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method: "POST",
        credentials,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new IdentityError("network", e instanceof Error ? e.message : "Network error");
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      throw new IdentityError(
        res.status === 429
          ? "rate_limited"
          : res.status === 401 || res.status === 403
            ? "unauthenticated"
            : res.status === 412
              ? "method_unavailable"
              : "unknown",
        err.message,
      );
    }
    return (await res.json()) as T;
  }

  return {
    async issue(challenge) {
      const r = await post<{ code?: unknown }>(
        "/identity/desktop/handoff",
        { challenge },
        "include",
      );
      if (typeof r.code !== "string") throw new IdentityError("unknown", "No sign-in code.");
      return r.code;
    },
    async exchange({ code, verifier }) {
      const r = await post<{ token?: unknown }>(
        "/identity/desktop/exchange",
        { code, verifier },
        "omit",
      );
      if (typeof r.token !== "string") throw new IdentityError("unknown", "No session token.");
      return r.token;
    },
  };
}

/** The Tauri `invoke` (or a test double): `invoke("auth_get_token")`. */
export type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/**
 * A `TokenStore` over the OS keychain commands (`auth_get_token` / `auth_set_token` /
 * `auth_clear_token`). A keychain that can't be read (locked, denied) reads as "no token" —
 * the person signs in again — and a write that fails is dropped, not thrown into a screen.
 */
export function keychainTokenStore(invoke: Invoke): TokenStore {
  return {
    async get() {
      try {
        const t = await invoke("auth_get_token");
        return typeof t === "string" && t.length > 0 ? t : null;
      } catch {
        return null;
      }
    },
    async set(token) {
      await invoke("auth_set_token", { token }).catch(() => undefined);
    },
    async clear() {
      await invoke("auth_clear_token").catch(() => undefined);
    },
  };
}

/** Better Auth over the keychain bearer token: the desktop console's `IdentityClient`. */
export function createDesktopIdentityClient(opts: {
  /** Better Auth's mount point, e.g. `https://api.academorix.com/auth`. */
  baseURL: string;
  apiBaseURL?: string;
  fetch?: typeof fetch;
  storage: TokenStore;
}): IdentityClient {
  return createBetterAuthIdentityClient({
    baseURL: opts.baseURL,
    ...(opts.apiBaseURL ? { apiBaseURL: opts.apiBaseURL } : {}),
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    bearer: opts.storage,
  });
}
