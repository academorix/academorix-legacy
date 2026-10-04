import { useOnboardingSummary } from "@academorix/api/react";
import { Redirect } from "expo-router";

import { PERSONAS } from "@/lib/persona";
import { useSession } from "@/lib/session";

/**
 * Entry: signed out → sign-in; signed in → the active persona's tab set. A member whose personal
 * journey should open (a new account's run, not put off with "Finish later" — spec 045 1.1) goes
 * to it first; finishing or putting it off returns here, and the summary then says home. If the
 * summary can't be read, home opens as usual.
 */
export default function Index() {
  const { status, persona } = useSession();
  const signedIn = status === "signedIn" && Boolean(persona);
  const summary = useOnboardingSummary(signedIn);

  if (!signedIn || !persona) return <Redirect href="/sign-in" />;
  // Wait for the summary so the journey opens before home is seen.
  if (summary.isLoading) return null;
  if (summary.data?.personal.autoOpen) return <Redirect href="/onboarding" />;
  return <Redirect href={PERSONAS[persona].root} />;
}
