import { queryKeys } from "@academorix/api/react";
import type { Me, Persona } from "@academorix/domain";
import { IdentityError, isConsoleOnly, refuseOnMobile } from "@academorix/identity";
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
import { identity } from "./identity";
import { forgetMemberConfig } from "./remote-config";
import { clearDeviceJourneys } from "./onboarding";

const PERSONA_KEY = "academorix.persona";

type Status = "loading" | "signedOut" | "signedIn";

interface SessionValue {
  status: Status;
  me: Me | null;
  /** The experience the user is in; one of `me.personas`. */
  persona: Persona | null;
  /**
   * Better Auth email + password. Resolves `"two_factor"` when the account has two-step
   * verification on (spec 044, 6.4): answer it with `verifyTwoFactor`.
   */
  signIn: (email: string, password: string) => Promise<"signed_in" | "two_factor">;
  verifyTwoFactor: (input: {
    factor: "totp" | "backup_code";
    code: string;
    trustDevice?: boolean;
  }) => Promise<void>;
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
 * Owns the session (through `@academorix/identity`, token in SecureStore) and the active
 * persona. Persona is a presentation choice — the server re-checks every request against grants.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [persona, setPersonaState] = useState<Persona | null>(null);

  const load = useCallback(
    async (preferred: string | null) => {
      const next = await qc.fetchQuery({ queryKey: queryKeys.me, queryFn: () => api.me() });
      if (isConsoleOnly(next)) {
        // Console-only staff (owner, finance …) use the web dashboard, not the app.
        await identity.signOut();
        refuseOnMobile(true);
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
      try {
        const [session, preferred] = await Promise.all([
          identity.session(),
          store.get(PERSONA_KEY),
        ]);
        if (!session) return setStatus("signedOut");
        await load(preferred);
      } catch {
        api.setToken(null);
        setStatus("signedOut");
      }
    })();
  }, [load]);

  /** A sign-in step finished with a session: load `me` and the persona. */
  const enter = useCallback(async () => {
    await api.signOut(); // forget any bearer pinned for the previous person
    qc.clear();
    await load(await store.get(PERSONA_KEY));
  }, [qc, load]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<"signed_in" | "two_factor"> => {
      const outcome = await identity.signInPassword({ email, password });
      if (outcome.status === "two_factor_required") return "two_factor";
      if (outcome.status !== "signed_in")
        throw new IdentityError(
          "unknown",
          "This sign-in needs a step the app doesn't support yet.",
        );
      await enter();
      return "signed_in";
    },
    [enter],
  );

  const verifyTwoFactor = useCallback(
    async (input: { factor: "totp" | "backup_code"; code: string; trustDevice?: boolean }) => {
      const outcome = await identity.verify2FA({
        factor: input.factor,
        code: input.code,
        trustDevice: input.trustDevice ?? false,
      });
      if (outcome.status !== "signed_in") throw new IdentityError("invalid_code");
      await enter();
    },
    [enter],
  );

  const signOut = useCallback(async () => {
    // Onboarding drafts on this device go with the session (spec 045, 2.6); the server runs stay.
    await clearDeviceJourneys(me?.activeTenantId, me?.user.id);
    await identity.signOut();
    await api.signOut();
    await store.del(PERSONA_KEY);
    // Remote config (spec 042, 6.5): the Member Config goes, the Bootstrap Config stays.
    forgetMemberConfig();
    qc.clear();
    setMe(null);
    setPersonaState(null);
    setStatus("signedOut");
  }, [qc, me]);

  const setPersona = useCallback(
    async (p: Persona) => {
      if (!me?.personas.includes(p)) return;
      setPersonaState(p);
      await store.set(PERSONA_KEY, p);
    },
    [me],
  );

  const value = useMemo(
    () => ({ status, me, persona, signIn, verifyTwoFactor, signOut, setPersona }),
    [status, me, persona, signIn, verifyTwoFactor, signOut, setPersona],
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
