/*
 * Ending the desktop app's session when the server may not be reachable (backlog 3D.4). The
 * session token is the only way to end its session from this computer, so it is forgotten only
 * once the server has answered. Sign-out tries a few times; if the server still can't be
 * reached the token stays in the keychain, marked "to be ended" (a flag, never the token, in
 * the webview's storage), the app treats itself as signed out, and the next launch or the next
 * sign-in ends it first. No imports, so it is tested (`scripts/desktop-session-end.test.mjs`).
 */

/** The flag's key: "a session in the keychain is waiting to be ended". Holds no secret. */
export const PENDING_END_KEY = "academorix.desktop.pendingSignOut";

export interface EndDeps {
  /** Ends the session on the server and then forgets the token; rejects (token kept) when it can't. */
  signOut(): Promise<void>;
  sleep(ms: number): Promise<void>;
  flag: { get(): boolean; set(on: boolean): void };
  /** Tries in all (default 3: now, after 0.5 s, after 1.5 s). */
  attempts?: number;
}

/** `ended`: the server answered and the token is gone. `pending`: kept, to be ended later. */
export async function endDesktopSession(deps: EndDeps): Promise<"ended" | "pending"> {
  const attempts = Math.max(1, deps.attempts ?? 3);
  for (let i = 0; i < attempts; i++) {
    try {
      await deps.signOut();
      deps.flag.set(false);
      return "ended";
    } catch {
      if (i < attempts - 1) await deps.sleep(500 * 3 ** i);
    }
  }
  deps.flag.set(true);
  return "pending";
}

/**
 * At launch and before a new sign-in: end a session left waiting. `none` when nothing was
 * waiting. While it is `pending` the app stays signed out and must not start a new sign-in
 * (the new token would replace the old one, whose session could then never be ended).
 */
export async function resumePendingEnd(deps: EndDeps): Promise<"none" | "ended" | "pending"> {
  if (!deps.flag.get()) return "none";
  return endDesktopSession({ ...deps, attempts: 1 });
}

/** The flag in the webview's storage; blocked storage reads as "nothing waiting". */
export function storageFlag(
  storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): EndDeps["flag"] {
  return {
    get() {
      try {
        return storage()?.getItem(PENDING_END_KEY) === "1";
      } catch {
        return false;
      }
    },
    set(on) {
      try {
        if (on) storage()?.setItem(PENDING_END_KEY, "1");
        else storage()?.removeItem(PENDING_END_KEY);
      } catch {
        /* blocked storage: this run still treats itself as signed out */
      }
    },
  };
}
