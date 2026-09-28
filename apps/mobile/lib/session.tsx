import { ApiError, isApiError } from "@academorix/api";
import { queryKeys } from "@academorix/api/react";
import type { Me, Persona } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api } from "./api";

const TOKEN_KEY = "academorix.session";
const PERSONA_KEY = "academorix.persona";

type Status = "loading" | "signedOut" | "signedIn";

interface SessionValue {
  status: Status;
  me: Me | null;
  /** The experience the user is in; one of `me.personas`. */
  persona: Persona | null;
  signIn: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  setPersona: (p: Persona) => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

const store = {
  get: (k: string) => SecureStore.getItemAsync(k).catch(() => null),
  set: (k: string, v: string) => SecureStore.setItemAsync(k, v).catch(() => undefined),
  del: (k: string) => SecureStore.deleteItemAsync(k).catch(() => undefined),
};

/**
 * Owns the session token (SecureStore) and the active persona. Persona is a
 * presentation choice — the server re-checks every request against grants.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [persona, setPersonaState] = useState<Persona | null>(null);

  const load = useCallback(
    async (preferred: string | null) => {
      const next = await qc.fetchQuery({ queryKey: queryKeys.me, queryFn: () => api.me() });
      if (next.personas.length === 0) {
        // Console-only staff (owner, finance …) use the web dashboard, not the app.
        await api.signOut();
        api.setToken(null);
        await store.del(TOKEN_KEY);
        throw new ApiError("permission_denied", "This account uses the Academorix web dashboard.");
      }
      const p = next.personas.find((x) => x === preferred) ?? next.personas[0] ?? null;
      setMe(next);
      setPersonaState(p);
      setStatus("signedIn");
    },
    [qc],
  );

  useEffect(() => {
    void (async () => {
      const [token, preferred] = await Promise.all([store.get(TOKEN_KEY), store.get(PERSONA_KEY)]);
      if (!token) return setStatus("signedOut");
      api.setToken(token);
      try {
        await load(preferred);
      } catch (e) {
        if (isApiError(e, "unauthenticated")) await store.del(TOKEN_KEY);
        api.setToken(null);
        setStatus("signedOut");
      }
    })();
  }, [load]);

  const signIn = useCallback(
    async (email: string) => {
      const { token } = await api.signIn({ email });
      await store.set(TOKEN_KEY, token);
      qc.clear();
      await load(await store.get(PERSONA_KEY));
    },
    [qc, load],
  );

  const signOut = useCallback(async () => {
    await api.signOut();
    api.setToken(null);
    await Promise.all([store.del(TOKEN_KEY), store.del(PERSONA_KEY)]);
    qc.clear();
    setMe(null);
    setPersonaState(null);
    setStatus("signedOut");
  }, [qc]);

  const setPersona = useCallback(
    async (p: Persona) => {
      if (!me?.personas.includes(p)) return;
      setPersonaState(p);
      await store.set(PERSONA_KEY, p);
    },
    [me],
  );

  const value = useMemo(
    () => ({ status, me, persona, signIn, signOut, setPersona }),
    [status, me, persona, signIn, signOut, setPersona],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside <SessionProvider>");
  return s;
}

/** The signed-in session; only call from screens behind the auth guard. */
export function useSignedIn(): SessionValue & { me: Me; persona: Persona } {
  const s = useSession();
  if (!s.me || !s.persona) throw new Error("useSignedIn called while signed out");
  return s as SessionValue & { me: Me; persona: Persona };
}
