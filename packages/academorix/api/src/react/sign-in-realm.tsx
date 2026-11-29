import { useMutation, useQuery } from "@tanstack/react-query";

import { isApiError } from "../core/errors";
import { useApi } from "./api-context";

/*
 * Sign-in by realm on the auth pages (ADR 0056). The context is keyed by the host it is for, so
 * every step of one sign-in reads it once; it changes rarely (a realm publishing its brand), so it
 * is kept for five minutes. Discovery is a mutation: it runs once per typed email, never cached.
 */

export const signInRealmKeys = {
  context: (host: string) => ["signInRealm", "context", host] as const,
};

/**
 * What `host` stands for before sign-in; `null` (no realm host) skips the call. A failed read is
 * tried twice more before the page says "try again" (it then offers no way in at all), except a
 * refusal for too many requests, which another request only prolongs.
 */
export const useSignInContext = (host: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: signInRealmKeys.context(host ?? ""),
    queryFn: () => api.signInContext(host ?? ""),
    enabled: Boolean(host),
    staleTime: 5 * 60_000,
    retry: (failures, error) => failures < 2 && !isApiError(error, "resource_exhausted"),
  });
};

/** After the email: the realm's single sign-on for that address, or its other ways in. */
export const useDiscoverSignIn = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { host: string; email: string }) => api.discoverSignIn(input),
  });
};
