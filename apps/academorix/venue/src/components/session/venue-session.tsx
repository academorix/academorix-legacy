import { isApiError } from "@academorix/api";
import { useMe } from "@academorix/api/react";
import { PRODUCT_LOCAL_STORES, type Me } from "@academorix/domain";
import { purgeOthersLocalStores } from "@academorix/web-ui/local-stores";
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

import { identity } from "@/functions/backend.function";
import { sessionLock } from "@/functions/session-lock.function";
import { sessionView, type SessionView } from "@/functions/session-view.function";

/*
 * Venue's session: the console's, read here. The cookie session is the same one on this host (ADR 0014 §4), so Venue
 * asks identity whether there is one and reads `me`; it never signs anyone in. A visitor with no session goes to the
 * console's sign-in and back (the gate does that). Whether the person may see anything is the server's answer
 * (`useCan`, then the API itself); a person with no console role simply has nothing to open here.
 */

interface VenueSession {
  status: SessionView;
  me: Me | null;
  /** Reads the session again (the outage state's Retry). */
  retry(): void;
  /** Ends the session on the server and goes to the console's sign-in (a full-document load). */
  signOut(): Promise<void>;
}

const SessionContext = createContext<VenueSession | null>(null);

export function VenueSessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  // undefined = not checked yet; the identity client has a session, never "has a token" (the cookie is HttpOnly).
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  const [checkFailed, setCheckFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    identity
      .session()
      .then((session) => {
        if (!live) return;
        // The lock store follows this session: another session starts unlocked.
        if (session) sessionLock.setSession(session.sessionId);
        setSignedIn(session !== null);
      })
      .catch(() => live && setCheckFailed(true));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a Retry (`attempt`) is the trigger
  }, [attempt]);

  const meQuery = useMe(signedIn === true);
  const me = meQuery.data ?? null;
  const status = sessionView({
    signedIn,
    checkFailed,
    hasMe: me !== null,
    meError: meQuery.error,
    unauthenticated: isApiError(meQuery.error, "unauthenticated"),
  });

  // Before any screen that reads them: what another person left in this browser goes (ADR 0079, the product's
  // local stores). The same person's own data stays.
  const userId = me?.user.id ?? null;
  useEffect(() => {
    if (userId) void purgeOthersLocalStores(PRODUCT_LOCAL_STORES.venue, userId);
  }, [userId]);

  const { refetch } = meQuery;
  const retry = useCallback(() => {
    if (signedIn === undefined || checkFailed) {
      setCheckFailed(false);
      setAttempt((n) => n + 1);
    } else void refetch();
  }, [signedIn, checkFailed, refetch]);

  const signOut = useCallback(async () => {
    await identity.signOut().catch(() => undefined);
    sessionLock.reset();
    await qc.cancelQueries().catch(() => undefined);
    qc.clear();
    window.location.assign("/sign-in");
  }, [qc]);

  const value = useMemo<VenueSession>(
    () => ({ status, me, retry, signOut }),
    [status, me, retry, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useVenueSession(): VenueSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useVenueSession must be used inside <VenueSessionProvider>");
  return session;
}
