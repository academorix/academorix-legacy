import { queryKeys } from "@academorix/api/react";
import type { Me, Persona } from "@academorix/domain";
import {
  IdentityError,
  isConsoleOnly,
  refuseOnMobile,
  type SignInMethod,
  type SignInOutcome,
} from "@academorix/identity";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as SecureStore from "expo-secure-store";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { api } from "../../functions/api.function";
import { backend } from "../../functions/live.function";
import { identity } from "../../functions/identity.function";
import { forgetMemberConfig } from "../../functions/remote-config.function";
import { clearDeviceJourneys } from "../../functions/onboarding.function";
import { storyGate } from "../../functions/story-gate.function";
import { clearCommunitySounds } from "../../functions/community-sound.function";
import { clearFirstRun } from "../../functions/first-run-store.function";
import { clearToursStore } from "../../functions/tours-store.function";
import { resetPerUserState } from "../../functions/session-reset.function";
import { dropPendingAppIcon } from "../../functions/app-icon.function";
import { secureKV } from "../../functions/appearance.function";
import { forgetCameraCredential } from "../../functions/camera-phone.function";
import { wipeDeskBoard } from "../../functions/desk-board-device.function";
import { forgetRequestKeys } from "../../functions/request-keys.function";
import { wipeOfflineQueue } from "../../functions/queue-device.function";
import { wipeMatchQueues } from "../../functions/match-queue-store.function";
import { clearBiometricUnlock } from "../../functions/biometric-keys.function";
import { push } from "../../functions/push.function";
import { personaStoreKey, resolvePersona } from "../../functions/persona.function";
import { bootFailure } from "../../functions/session-boot.function";

// Before OD-2 the persona was remembered once per device; still read so nobody is asked again.
const LEGACY_PERSONA_KEY = "academorix.persona";

/**
 * `unreachable` (ACA-2949): the cold-start session read got no answer (no connection, a timeout,
 * a server failure). The member is NOT signed out and the stored token is untouched; the root
 * layout shows the can't-reach state and `retry` reads the session again.
 */
export type Status = "loading" | "signedOut" | "signedIn" | "unreachable";

interface SessionValue {
  status: Status;
  me: Me | null;
  /** The experience the user is in; one of `me.personas`. */
  persona: Persona | null;
  /**
   * False until this device has a persona for the academy (spec 054 OD-2): a member with several
   * is asked once, then the choice is remembered per academy.
   */
  personaPicked: boolean;
  /**
   * Better Auth email + password. Resolves `"two_factor"` when the account has two-step
   * verification on (spec 044, 6.4): answer it with `verifyTwoFactor`.
   */
  signIn: (email: string, password: string) => Promise<"signed_in" | "two_factor">;
  /**
   * Any other sign-in step (passkey, magic link, Apple / Google ID token): runs `step` and, when
   * it signed in, loads `me`. `"two_factor"` as for `signIn`.
   */
  signInWith: (
    method: SignInMethod,
    step: () => Promise<SignInOutcome>,
  ) => Promise<"signed_in" | "two_factor">;
  /** How this device last signed in (null until a sign-in in this run of the app). */
  lastMethod: SignInMethod | null;
  /**
   * ACA-2770: after a `"two_factor"` answer, how many days "Don't ask again on this device" may
   * offer (the server's realm policy; 0: no box). A device this account trusted skipped the step.
   */
  twoFactorRememberDays: number;
  verifyTwoFactor: (input: {
    factor: "totp" | "backup_code";
    code: string;
    trustDevice?: boolean;
  }) => Promise<void>;
  /**
   * `status === "unreachable"` only: reads the stored session again (Try again). The can't-reach
   * state stays up while it runs; a real refusal then signs the member out, a failure leaves it
   * showing.
   */
  retry: () => void;
  /** Signs out — or, inside a support session, only ends that session. */
  signOut: () => Promise<void>;
  setPersona: (p: Persona) => Promise<void>;
  /**
   * Reads `me` again after the active academy changed (a push tap's switch, row 15.12) and picks
   * the persona: `prefer` when the member holds it there (remembered for the academy), else the
   * one this device remembered. Resolves the persona the app is now in.
   */
  reload: (prefer?: Persona | null) => Promise<Persona | null>;
  /** True while an operator's Impersonation Session token is pinned (spec 046, 3.8). */
  support: boolean;
  /**
   * Opens an Impersonation Session from the operator-signed deep link: pins `token` in memory on
   * the API client (never SecureStore, never logged), checks the server reports an Acting-For
   * Marker, then loads the member's `me`. Rejects — and forgets the token — for anything else.
   */
  enterSupportSession: (token: string) => Promise<void>;
  /** Drops the support token; the app returns to the sign-in screen. */
  endSupportSession: () => Promise<void>;
}

/** Why a support deep link was refused (the enter screen words it). */
export class SupportEnterError extends Error {
  constructor(readonly reason: "invalid" | "console_only") {
    super(`support link refused: ${reason}`);
    this.name = "SupportEnterError";
  }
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
  const [personaPicked, setPersonaPicked] = useState(false);
  const [support, setSupport] = useState(false);
  const supportRef = useRef(false);

  /** Drops everything held for the previous person (see `session-reset.ts`). */
  const resetClientState = useCallback(
    (opts?: { signingOut?: boolean }) =>
      resetPerUserState({
        forgetApiState: () => api.signOut(),
        queryClient: qc,
        clearImageCache: () => Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()]),
        forgetMemberConfig,
        closeRealtime: () => backend?.realtime.close(),
        wipeOfflineQueue: opts?.signingOut ? wipeOfflineQueue : undefined,
        wipeMatchQueues: opts?.signingOut ? () => wipeMatchQueues(AsyncStorage) : undefined,
        wipeDeskBoard,
        dropPendingAppIcon: () => dropPendingAppIcon(secureKV),
        forgetRequestKeys,
        forgetCameraCredential,
      }),
    [qc],
  );

  const load = useCallback(async () => {
    const next = await qc.fetchQuery({ queryKey: queryKeys.me, queryFn: () => api.me() });
    if (isConsoleOnly(next)) {
      // Accounts with no app persona (DSL-only, viewer) use the web dashboard, not the app.
      await identity.signOut();
      refuseOnMobile(true);
    }
    const remembered =
      (next.activeTenantId ? await store.get(personaStoreKey(next.activeTenantId)) : null) ??
      (await store.get(LEGACY_PERSONA_KEY));
    const { persona: p, picked } = resolvePersona(next.personas, remembered);
    setMe(next);
    setPersonaState(p);
    setPersonaPicked(picked);
    setStatus("signedIn");
  }, [qc]);

  /**
   * Cold start (ACA-2949): reads the stored session, then `me`, and answers the status to settle
   * on. Only a real refusal (the server says unauthenticated, or the account is console-only)
   * leaves the member signed out; a read that got no answer is `unreachable` and keeps the token
   * in SecureStore, so an outage or a dead connection never signs anyone out.
   */
  const boot = useCallback(async (): Promise<Status> => {
    try {
      const session = await identity.session();
      if (!session) return "signedOut";
      await load();
      return "signedIn";
    } catch (e) {
      if (bootFailure(e) === "unreachable") return "unreachable";
      api.setToken(null);
      return "signedOut";
    }
  }, [load]);

  useEffect(() => {
    void (async () => setStatus(await boot()))();
  }, [boot]);

  const retrying = useRef(false);
  const retry = useCallback(() => {
    // The can't-reach state stays up while it reads (no blank screen); one read at a time.
    if (retrying.current) return;
    retrying.current = true;
    void boot()
      .then(setStatus)
      .finally(() => {
        retrying.current = false;
      });
  }, [boot]);

  /** A sign-in step finished with a session: load `me` and the persona. */
  const enter = useCallback(async () => {
    // Forget the bearer, cached JWT and every cached read of whoever used the app before.
    await resetClientState();
    await load();
  }, [resetClientState, load]);

  const [lastMethod, setLastMethod] = useState<SignInMethod | null>(null);
  const [twoFactorRememberDays, setTwoFactorRememberDays] = useState(0);

  const signInWith = useCallback(
    async (
      method: SignInMethod,
      step: () => Promise<SignInOutcome>,
    ): Promise<"signed_in" | "two_factor"> => {
      const outcome = await step();
      setLastMethod(method);
      if (outcome.status === "two_factor_required") {
        setTwoFactorRememberDays(outcome.rememberDays ?? 0);
        return "two_factor";
      }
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

  const signIn = useCallback(
    (email: string, password: string) =>
      signInWith("password", () => identity.signInPassword({ email, password })),
    [signInWith],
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

  const enterSupportSession = useCallback(
    async (token: string) => {
      // Whatever was showing belongs to someone else: nothing cached survives the switch.
      await resetClientState();
      api.setToken(token);
      try {
        const marker = await api.supportSession();
        if (!marker.actingFor) throw new SupportEnterError("invalid");
        const next = await qc.fetchQuery({ queryKey: queryKeys.me, queryFn: () => api.me() });
        if (isConsoleOnly(next)) throw new SupportEnterError("console_only");
        supportRef.current = true;
        setSupport(true);
        setMe(next);
        setPersonaState(next.personas[0] ?? null);
        // The operator sees what the member would; this device's choice is never asked or kept.
        setPersonaPicked(true);
        setStatus("signedIn");
      } catch (e) {
        await resetClientState();
        throw e instanceof SupportEnterError ? e : new SupportEnterError("invalid");
      }
    },
    [qc, resetClientState],
  );

  const endSupportSession = useCallback(async () => {
    // The support token lived only in memory; the member's own stored session is not touched.
    supportRef.current = false;
    setSupport(false);
    await resetClientState();
    setMe(null);
    setPersonaState(null);
    setStatus("signedOut");
  }, [resetClientState]);

  const signOut = useCallback(async () => {
    if (supportRef.current) return endSupportSession();
    // Onboarding drafts on this device go with the session (spec 045, 2.6); the server runs stay.
    await clearDeviceJourneys(me?.activeTenantId, me?.user.id);
    // Seen tours on this device go too (spec 053, 6.6); the server copy stays with the person.
    await clearToursStore(me?.user.id);
    await clearFirstRun(me?.user.id);
    await clearCommunitySounds(me?.user.id);
    // Face ID unlock was this person's choice; whoever signs in next opts in themselves.
    await clearBiometricUnlock();
    storyGate.reset();
    // Stop pushes to this device for the person leaving (spec 050, 14.2); needs the session, so first.
    // shortcut: an offline failure is dropped, not queued; upgrade with the offline queue (14.x).
    await push
      .getToken()
      .then((t) => (t ? api.unregisterPushDevice({ token: t }) : undefined))
      .catch(() => undefined);
    // The server session and the SecureStore token end even if the request fails (offline).
    await identity.signOut().catch(() => undefined);
    await Promise.all([
      store.del(LEGACY_PERSONA_KEY),
      ...(me?.memberships ?? []).map((m) => store.del(personaStoreKey(m.tenant.id))),
    ]);
    // API client state (pinned bearer, cached JWT), every cached query, private images and the
    // Member Config (spec 042, 6.5 — the Bootstrap Config stays), and the offline queue the
    // leave guard has already offered to send (spec 054 11.6).
    await resetClientState({ signingOut: true });
    setMe(null);
    setPersonaState(null);
    setStatus("signedOut");
  }, [resetClientState, me, endSupportSession]);

  const setPersona = useCallback(
    async (p: Persona) => {
      if (!me?.personas.includes(p)) return;
      setPersonaState(p);
      setPersonaPicked(true);
      // A support session never rewrites this device's remembered persona.
      if (!supportRef.current && me.activeTenantId)
        await store.set(personaStoreKey(me.activeTenantId), p);
    },
    [me],
  );

  const reload = useCallback(
    async (prefer?: Persona | null): Promise<Persona | null> => {
      const next = await qc.fetchQuery({
        queryKey: queryKeys.me,
        queryFn: () => api.me(),
        staleTime: 0,
      });
      const preferred = prefer && next.personas.includes(prefer) ? prefer : null;
      // A support session neither reads nor rewrites this device's remembered persona.
      const keep = !supportRef.current && next.activeTenantId;
      const remembered = keep ? await store.get(personaStoreKey(next.activeTenantId)) : null;
      const { persona: p, picked } = resolvePersona(next.personas, preferred ?? remembered);
      setMe(next);
      setPersonaState(p);
      setPersonaPicked(picked || supportRef.current);
      if (preferred && keep) await store.set(personaStoreKey(next.activeTenantId), preferred);
      return p;
    },
    [qc],
  );

  const value = useMemo(
    () => ({
      status,
      me,
      persona,
      personaPicked,
      signIn,
      signInWith,
      lastMethod,
      twoFactorRememberDays,
      verifyTwoFactor,
      retry,
      signOut,
      setPersona,
      reload,
      support,
      enterSupportSession,
      endSupportSession,
    }),
    [
      status,
      me,
      persona,
      personaPicked,
      signIn,
      signInWith,
      lastMethod,
      twoFactorRememberDays,
      verifyTwoFactor,
      retry,
      signOut,
      setPersona,
      reload,
      support,
      enterSupportSession,
      endSupportSession,
    ],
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
