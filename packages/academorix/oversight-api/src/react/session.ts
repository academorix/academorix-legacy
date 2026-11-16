import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { OversightCalls } from "../contracts/api";
import type { SessionEndReason } from "../contracts/auth";
import type { DemoShow } from "../contracts/session";
import { isUnauthenticated, sessionEndReason } from "../core/errors";
import { useOversightApi } from "./context";
import { oversightKey, useDemoWrite, useOversightRead, useOversightWrite } from "./hooks";

/**
 * What the host stands for, before sign-in: the authority's name, brand, languages, methods and
 * legal links, presentation-safe only (`unknown_host` is a state of the answer). The jurisdiction
 * profile is `useSession().data.profile`, behind the session.
 */
export const useSignInContext = (host: string) =>
  useOversightRead("session", "getSignInContext", { host }, { staleTime: 60_000 });

/**
 * The signed-in official, their authority's profile, reach and capabilities. `data` is `null`
 * when nobody is signed in (an `unauthenticated` answer is a state here, not an error).
 */
export function useSession() {
  const api = useOversightApi();
  const qc = useQueryClient();
  return useQuery(oversightSessionOptions(api, qc));
}

/** The react-query options of the session read, kept apart from the hook so they run without React. */
export function oversightSessionOptions(api: OversightCalls, qc: QueryClient) {
  const ended = oversightKey("session", "sessionEnded");
  return {
    queryKey: oversightKey("session", "getSession"),
    queryFn: async () => {
      try {
        const session = await api.getSession();
        qc.setQueryData<SessionEndReason | null>(ended, null);
        return session;
      } catch (e) {
        if (isUnauthenticated(e)) {
          // Signed out: remember why a session ended (`useSessionEndReason`) for the sign-in page.
          qc.setQueryData<SessionEndReason | null>(ended, sessionEndReason(e) ?? null);
          return null;
        }
        throw e;
      }
    },
    staleTime: 30_000,
    retry: false,
  };
}

/** Start sign-in with one of the profile's methods. Everything is asked again afterwards. */
export const useStartSignIn = () => useOversightWrite("startSignIn", "all");

/**
 * The address that starts a sign-in on this host, or `null` while the adapter plays the identity
 * provider (the fixture: `useStartSignIn` signs the sample official in). On a real server the page
 * only redirects the browser to the Academorix sign-in host (spec 7.8.2): `buildSignInRedirect`
 * names the host and the destination and returns the address with its `state` and PKCE challenge.
 */
export function useSignInRedirect() {
  return useOversightApi().buildSignInRedirect;
}

export function useSignOut() {
  const qc = useQueryClient();
  const write = useOversightWrite("signOut", "all");
  return {
    ...write,
    /** Signs out and forgets every answer kept in memory. */
    signOut: async () => {
      await write.mutateAsync({});
      // Forget every answer and ask again, so the sign-in page shows at once.
      await qc.resetQueries();
    },
  };
}

/*
 * The demo extension (the fixture adapter only). `available` is false on a real server, and the
 * demo menu hides itself.
 */

export function useDemo() {
  const api = useOversightApi();
  const demo = api.demo;
  const authorities = useQuery({
    queryKey: oversightKey("demo", "listDemoAuthorities"),
    queryFn: () => demo!.listDemoAuthorities(),
    enabled: demo !== null,
  });
  const officials = useQuery({
    queryKey: oversightKey("demo", "listDemoOfficials"),
    queryFn: () => demo!.listDemoOfficials(),
    enabled: demo !== null,
  });
  const unavailable = () => Promise.reject(new Error("The demo extension is not available."));
  const signInAs = useDemoWrite<{ officialId: string }>((i) =>
    demo ? demo.signInAs(i) : unavailable(),
  );
  const switchAuthority = useDemoWrite<{ authorityId: string }>((i) =>
    demo ? demo.switchAuthority(i) : unavailable(),
  );
  const reset = useDemoWrite<object>((i) => (demo ? demo.resetDemoData(i) : unavailable()));
  const shows = useQuery({
    queryKey: oversightKey("demo", "getDemoShows"),
    queryFn: () => demo!.getDemoShows(),
    enabled: demo !== null,
  });
  const setShow = useDemoWrite<{ show: DemoShow; on: boolean }>((i) =>
    demo ? demo.setDemoShow(i) : unavailable(),
  );
  return {
    available: demo !== null,
    authorities: authorities.data ?? [],
    officials: officials.data ?? [],
    /** The states of the product the demo is showing (`null` until known). */
    shows: shows.data ?? null,
    setShow,
    signInAs,
    switchAuthority,
    reset,
  };
}
