/*
 * Ending the desktop app's session when the server may not be reachable (backlog 3D.4). The
 * session token is the only way to end its session from this computer, so it is forgotten only
 * once the server has answered.
 *
 * A value-free marker, "this session is to be ended", is set BEFORE the first try and removed
 * only when the server answered. It lives in the keychain next to the token (`auth_set_ending`
 * / `auth_is_ending` in `src-tauri/src/auth.rs`), not in the webview's storage, so clearing
 * site data cannot lose it, and deleting the token removes it. So whatever cuts a sign-out
 * short (offline, the app quit between tries), the next launch or the next sign-in finds the
 * marker and ends that session first; until then the app treats itself as signed out.
 * No imports, so it is tested (`scripts/__tests__/desktop-session-end.test.mjs`).
 */

export interface EndDeps {
  /** Ends the session on the server and then forgets the token; rejects (token kept) when it can't. */
  signOut(): Promise<void>;
  sleep(ms: number): Promise<void>;
  /** The marker next to the token. */
  flag: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
  /** Tries in all (default 3: now, after 0.5 s, after 1.5 s). */
  attempts?: number;
}

/** `ended`: the server answered and the token is gone. `pending`: kept, to be ended later. */
export async function endDesktopSession(deps: EndDeps): Promise<"ended" | "pending"> {
  const attempts = Math.max(1, deps.attempts ?? 3);
  // First, before anything can interrupt: from here on this session is not to be used again.
  await deps.flag.set(true);
  for (let i = 0; i < attempts; i++) {
    try {
      await deps.signOut();
      await deps.flag.set(false);
      return "ended";
    } catch {
      if (i < attempts - 1) await deps.sleep(500 * 3 ** i);
    }
  }
  return "pending";
}

/**
 * At launch and before a new sign-in: end a session left waiting. `none` when nothing was
 * waiting. While it is `pending` the app stays signed out and must not start a new sign-in
 * (the new token would replace the old one, whose session could then never be ended).
 */
export async function resumePendingEnd(deps: EndDeps): Promise<"none" | "ended" | "pending"> {
  if (!(await deps.flag.get())) return "none";
  return endDesktopSession({ ...deps, attempts: 1 });
}

/**
 * The marker over the shell's two commands. `invoke` resolves `undefined` when the shell
 * refuses or is absent: an unreadable marker reads as "nothing waiting".
 */
export function shellFlag(
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T | undefined>,
): EndDeps["flag"] {
  return {
    get: async () => (await invoke<boolean>("auth_is_ending")) === true,
    set: async (on) => {
      await invoke("auth_set_ending", { on });
    },
  };
}
