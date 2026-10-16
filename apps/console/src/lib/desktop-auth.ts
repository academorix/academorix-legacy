import { jwtBearerAuth } from "@academorix/identity/native";
import {
  authorizeUrl,
  createDesktopHandoff,
  createPkce,
  createDesktopIdentityClient,
  keychainTokenStore,
  parseAuthorizeParams,
  callbackUrl,
  type DesktopHandoff,
  type Invoke,
  type Pkce,
} from "@academorix/identity/desktop";
import { IdentityError, type IdentityClient, type TokenStore } from "@academorix/identity";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { CONSOLE_APEX } from "./workspace-host";

/*
 * Desktop (Tauri) auth, backlog 3D.4 — the console's side. In the desktop shell the session is a
 * Better Auth bearer token in the OS keychain (Rust commands in `src-tauri/src/auth.rs`), not
 * the browser cookie (the webview is served from `tauri://localhost`, where the API's cookie is
 * third-party); sign-in runs in the SYSTEM browser and returns by the `academorix://auth/callback`
 * deep link as a one-time code, exchanged here with the PKCE verifier that never left this
 * window's memory. See `@academorix/identity/desktop` for the flow and the threat model.
 *
 * On the web every export is inert: `isDesktop()` is false and nothing here is reached.
 */

export const isDesktop = (): boolean => typeof window !== "undefined" && isTauri();

const tauriInvoke: Invoke = (cmd, args) => invoke(cmd, args);

/** The session token, in the OS keychain: every call is a Rust command. */
export const desktopSession: TokenStore = keychainTokenStore(tauriInvoke);

/** The API bearer for the desktop: a short-lived JWT minted from the keychain session token. */
export const desktopBearer = (apiBaseURL: string) =>
  jwtBearerAuth({ authBaseURL: `${apiBaseURL.replace(/\/$/, "")}/auth`, session: desktopSession });

/** Better Auth over the keychain token: the desktop console's identity client. */
export const desktopIdentity = (baseURL: string): IdentityClient =>
  createDesktopIdentityClient({ baseURL: `${baseURL}/auth`, apiBaseURL: baseURL, storage: desktopSession });

/** Where the system browser signs in: this build's console (the dev server under `tauri dev`). */
export const consoleOrigin = (): string =>
  import.meta.env.DEV ? "http://localhost:3200" : `https://${CONSOLE_APEX}`;

/** How long the app waits for the browser to come back before giving up. */
export const BROWSER_SIGN_IN_TIMEOUT_MS = 10 * 60_000;

interface BrowserSignInDeps {
  handoff: DesktopHandoff;
  store: TokenStore;
  open(url: string): Promise<void>;
  /** Subscribes to the deep-link callback; returns the unsubscribe. */
  onCallback(handler: (cb: { code: string; state: string }) => void): Promise<() => void>;
  pkce(): Promise<Pkce>;
  origin: string;
  timeoutMs?: number;
}

/**
 * Opens the system browser and resolves once the callback came back and the one-time code was
 * exchanged for this app's own session token (now in the keychain). A callback whose `state`
 * isn't this attempt's is ignored (a stale tab, another program's link). Rejects with
 * `cancelled` when `signal` aborts or the browser never returns, and with the server's refusal
 * when the code is rejected.
 */
export async function signInWithBrowser(
  deps: BrowserSignInDeps,
  signal?: AbortSignal,
): Promise<void> {
  const pkce = await deps.pkce();
  let stop: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const cancelled = () => reject(new IdentityError("cancelled", "Sign-in was cancelled."));
      if (signal?.aborted) return cancelled();
      signal?.addEventListener("abort", cancelled, { once: true });
      timer = setTimeout(cancelled, deps.timeoutMs ?? BROWSER_SIGN_IN_TIMEOUT_MS);
      let consumed = false;
      deps
        .onCallback((cb) => {
          if (consumed || cb.state !== pkce.state) return;
          consumed = true;
          deps.handoff
            .exchange({ code: cb.code, verifier: pkce.verifier })
            .then((token) => deps.store.set(token))
            .then(resolve, reject);
        })
        .then((unlisten) => {
          stop = unlisten;
          // Listening first, so a fast callback can't be missed.
          return deps.open(authorizeUrl(deps.origin, pkce));
        })
        .catch(reject);
    });
  } finally {
    clearTimeout(timer);
    stop?.();
  }
}

/** The real thing: Tauri events, the Rust browser opener and the API's handoff endpoints. */
export const signInWithSystemBrowser = (apiBaseURL: string, signal?: AbortSignal): Promise<void> =>
  signInWithBrowser(
    {
      handoff: createDesktopHandoff({ apiBaseURL }),
      store: desktopSession,
      open: (url) => invoke("auth_open_browser", { url }),
      onCallback: (handler) =>
        listen<{ code: string; state: string }>("auth://code", (e) => handler(e.payload)),
      pkce: () => createPkce(),
      origin: consoleOrigin(),
    },
    signal,
  );

/*
 * The browser side (a normal tab on the console, `/desktop/authorize`): the desktop app sent a
 * PKCE challenge + state in the URL; once the person is signed in here, the API hands back a
 * one-time code and the page returns to the app through the deep link.
 */

/** Remembered across the sign-in page (and OAuth / magic-link round trips) for this tab only. */
const PENDING_KEY = "academorix.console.desktopHandoff";

export type DesktopAuthorizeRequest = { challenge: string; state: string };

/** Reads the request from the page URL, remembering it; falls back to what an earlier load saved. */
export function readAuthorizeRequest(search: string): DesktopAuthorizeRequest | null {
  const fresh = parseAuthorizeParams(search);
  try {
    if (fresh) {
      window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const saved = window.sessionStorage.getItem(PENDING_KEY);
    return saved
      ? parseAuthorizeParams(`?${new URLSearchParams(JSON.parse(saved) as Record<string, string>)}`)
      : null;
  } catch {
    return fresh;
  }
}

export function forgetAuthorizeRequest(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage blocked: nothing was kept */
  }
}

/** Trades the challenge for a code with the browser's session and builds the deep link. */
export async function authorizeDesktop(
  apiBaseURL: string,
  req: DesktopAuthorizeRequest,
): Promise<string> {
  const code = await createDesktopHandoff({ apiBaseURL }).issue(req.challenge);
  return callbackUrl({ code, state: req.state });
}
