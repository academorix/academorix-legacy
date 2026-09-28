import { isApiError } from "@academorix/api";
import { queryKeys, useApi, useMe } from "@academorix/api/react";
import type { Me } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/**
 * Console (web dashboard) session. The token lives in localStorage so a reload keeps
 * you signed in — with the in-memory fixture the data itself resets on reload, which
 * is expected. Only accounts whose `Me.consoleRole` is set may stay signed in here;
 * families and coaches are sent to the mobile app. The server's answer is the
 * authority: every console read also returns `permission_denied` for them.
 */

const STORAGE_KEY = "academorix.console.token";

function readToken(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
function writeToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(STORAGE_KEY, token);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* private mode / blocked storage — the session just won't survive a reload */
  }
}

export type ConsoleStatus = "loading" | "signed_out" | "ready";

export type SignInResult =
  | { ok: true }
  | { ok: false; reason: "no_console"; name: string }
  | { ok: false; reason: "unknown_account" | "error"; message: string };

interface ConsoleSession {
  status: ConsoleStatus;
  me: Me | null;
  signIn(email: string): Promise<SignInResult>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<ConsoleSession | null>(null);

export function ConsoleSessionProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const qc = useQueryClient();
  // undefined = storage not read yet (first client render)
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const t = readToken();
    api.setToken(t);
    setToken(t);
  }, [api]);

  const meQuery = useMe(Boolean(token));

  const clear = useCallback(() => {
    api.setToken(null);
    writeToken(null);
    setToken(null);
    qc.removeQueries({ queryKey: queryKeys.me });
  }, [api, qc]);

  // A stale token, or a non-console account that slipped in: drop it.
  const me = meQuery.data ?? null;
  const unauthenticated = isApiError(meQuery.error, "unauthenticated");
  const notConsole = me !== null && !me.consoleRole;
  useEffect(() => {
    if (token && (unauthenticated || notConsole)) clear();
  }, [token, unauthenticated, notConsole, clear]);

  const signIn = useCallback(
    async (email: string): Promise<SignInResult> => {
      try {
        const { token: t } = await api.signIn({ email });
        api.setToken(t);
        const who = await api.me();
        if (!who.consoleRole) {
          await api.signOut();
          api.setToken(null);
          return { ok: false, reason: "no_console", name: who.user.firstName };
        }
        qc.clear();
        qc.setQueryData(queryKeys.me, who);
        writeToken(t);
        setToken(t);
        return { ok: true };
      } catch (e) {
        if (isApiError(e, "unauthenticated"))
          return { ok: false, reason: "unknown_account", message: "No account with that email." };
        return {
          ok: false,
          reason: "error",
          message: isApiError(e) ? e.message : "Sign-in failed. Try again.",
        };
      }
    },
    [api, qc],
  );

  const signOut = useCallback(async () => {
    try {
      await api.signOut();
    } finally {
      clear();
      qc.clear();
    }
  }, [api, clear, qc]);

  const status: ConsoleStatus =
    token === undefined
      ? "loading"
      : token === null
        ? "signed_out"
        : me?.consoleRole
          ? "ready"
          : meQuery.isError && !unauthenticated
            ? "ready" // a transient error: let the shell render its own error state
            : "loading";

  const value = useMemo<ConsoleSession>(
    () => ({ status, me: me?.consoleRole ? me : null, signIn, signOut }),
    [status, me, signIn, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useConsoleSession(): ConsoleSession {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useConsoleSession must be used inside <ConsoleSessionProvider>");
  return s;
}

/** Only same-app dashboard paths are accepted as a post-sign-in destination. */
export function safeNext(next: string | null | undefined): string {
  return next && /^(\/[\w-]+)*\/?$/.test(next) && !next.startsWith("//") && next !== "/sign-in"
    ? next
    : "/";
}
