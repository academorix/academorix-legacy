import type { TokenStore } from "@academorix/identity";
import type { DesktopHandoff, Pkce } from "@academorix/identity/desktop";

/*
 * The system-browser sign-in wait, free of Tauri imports so it is unit-tested (`lib/desktop-auth.ts`
 * wires the real pieces; backlog 3D.4). Only types are imported, so Node can run it.
 */

/** How long the app waits for the browser to come back before giving up. */
export const BROWSER_SIGN_IN_TIMEOUT_MS = 10 * 60_000;

export interface BrowserSignInDeps {
  handoff: DesktopHandoff;
  store: TokenStore;
  open(url: string): Promise<void>;
  /** Subscribes to the deep-link callback; returns the unsubscribe. */
  onCallback(handler: (cb: { code: string; state: string }) => void): Promise<() => void>;
  pkce(): Promise<Pkce>;
  /** The system-browser URL for this attempt (`authorizeUrl` of `@academorix/identity/desktop`). */
  authorizeUrl(pkce: Pkce): string;
  /** The error a cancelled or timed-out wait rejects with (an `IdentityError("cancelled")`). */
  cancelled(): Error;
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
  const listener: { stop?: () => void } = {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const cancelled = () => reject(deps.cancelled());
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
          listener.stop = unlisten;
          // Listening first, so a fast callback can't be missed.
          return deps.open(deps.authorizeUrl(pkce));
        })
        .catch(reject);
    });
  } finally {
    clearTimeout(timer);
    listener.stop?.();
  }
}
