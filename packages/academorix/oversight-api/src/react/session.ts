import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { DemoShow } from "../contracts/session";
import { isApiError } from "../core/errors";
import { useOversightApi } from "./context";
import { oversightKey, useDemoWrite, useOversightRead, useOversightWrite } from "./hooks";

/** The host's authority and jurisdiction profile, before sign-in. */
export const useSignInContext = () =>
  useOversightRead("session", "getSignInContext", undefined, { staleTime: 60_000 });

/**
 * The signed-in official, their authority's profile, reach and capabilities. `data` is `null`
 * when nobody is signed in (an `unauthenticated` answer is a state here, not an error).
 */
export function useSession() {
  const api = useOversightApi();
  return useQuery({
    queryKey: oversightKey("session", "getSession"),
    queryFn: async () => {
      try {
        return await api.getSession();
      } catch (e) {
        if (isApiError(e, "unauthenticated")) return null;
        throw e;
      }
    },
    staleTime: 30_000,
    retry: false,
  });
}

/** Start sign-in with one of the profile's methods. Everything is asked again afterwards. */
export const useStartSignIn = () => useOversightWrite("startSignIn", "all");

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
