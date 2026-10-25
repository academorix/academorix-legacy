import type { SocialProvider } from "@academorix/identity";
import { useQuery } from "@tanstack/react-query";

import { identity } from "@/lib/identity";

/*
 * The sign-in methods this environment offers, before any email is typed (CON-001,
 * `POST /identity/sign-in-options`): the same answer for everyone, so it is cached for the visit.
 * A provider appears only when the server has it configured.
 */

const SIGN_IN_OPTIONS_KEY = ["identity", "signInOptions"] as const;

/** First-screen order: Google, Apple, Microsoft, then UAE PASS. */
const ORDER: readonly SocialProvider[] = ["google", "apple", "microsoft", "uaepass"];

export function useSignInOptions() {
  const q = useQuery({
    queryKey: SIGN_IN_OPTIONS_KEY,
    queryFn: () => identity.signInOptions(),
    staleTime: Infinity,
    retry: 1,
  });
  const offered = q.data?.socialProviders ?? [];
  return {
    providers: ORDER.filter((p) => offered.includes(p)),
    /** Until the answer arrives the passkey button shows (every environment offers it today). */
    passkey: q.data ? q.data.methods.includes("passkey") : true,
    isPending: q.isPending,
  };
}
