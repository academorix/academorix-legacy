import { useMySecurity, useOnboardingSummary } from "@academorix/api/react";
import { Redirect } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";

import { HomeRedirect } from "@/lib/deep-link-runtime";
import { useFirstRunFlag } from "@/lib/first-run-store";
import { PERSONAS } from "@/lib/persona";
import { useSession } from "@/lib/session";
import { hasSeenWelcome } from "@/lib/welcome-store";

/**
 * Entry: signed out → sign-in; signed in → the active persona's tab set. A member whose personal
 * journey should open (a new account's run, not put off with "Finish later" — spec 045 1.1) goes
 * to it first, then the arrival journey (spec 057 §6.3); a member of two or more academies picks
 * one first, and one whose academy now requires a passkey or two-step verification enrols before
 * anything else. A member with several personas picks one once per academy on this device (spec 054
 * OD-2). Finishing or putting a journey off returns here, and the summary then says home. If
 * the summary can't be read, home opens as usual.
 */
export default function Index() {
  const { status, persona, personaPicked, me } = useSession();
  const signedIn = status === "signedIn" && Boolean(persona);
  const summary = useOnboardingSummary(signedIn);
  const security = useMySecurity(signedIn);
  const academyPicked = useFirstRunFlag("academyPicked", signedIn ? me?.user.id : undefined);
  const [seen, setSeen] = useState<boolean | null>(null);
  useEffect(() => {
    void hasSeenWelcome().then(setSeen);
  }, []);
  const multi = (me?.memberships.length ?? 0) >= 2;
  // Reading the device flag, or (signed in) the summary, security state and academy pick.
  const waiting =
    !signedIn || !persona
      ? seen === null
      : !me?.academySuspended &&
        (summary.isLoading || security.isLoading || (multi && academyPicked === undefined));
  // The root layout leaves the splash up on this route until it knows where to go (MOB-026).
  useEffect(() => {
    if (!waiting) void SplashScreen.hideAsync();
  }, [waiting]);

  if (!signedIn || !persona) {
    if (seen === null) return null;
    return <Redirect href={seen ? "/sign-in" : "/welcome"} />;
  }
  // A platform operator suspended the academy (row 2.41): explain before anything else loads.
  if (me?.academySuspended) return <Redirect href="/suspended" />;
  // First run (spec 057 §6.3): academy pick → personal journey → arrival → home. Wait for the
  // summary and the device flag so nothing flashes before home.
  if (summary.isLoading || security.isLoading || (multi && academyPicked === undefined))
    return null;
  if (multi && academyPicked === null)
    return <Redirect href={{ pathname: "/switch-academy", params: { firstRun: "1" } }} />;
  // The academy's factor rule is overdue (spec 044, 7.4): enrol before anything else opens.
  const s = security.data;
  if (s?.enrolmentDue && s.passkeys === 0 && !s.totp) return <Redirect href="/security/required" />;
  // Several personas and none remembered for this academy on this device: ask once (spec 054 OD-2).
  if (!personaPicked)
    return <Redirect href={{ pathname: "/switch-profile", params: { firstRun: "1" } }} />;
  if (summary.data?.personal.autoOpen) return <Redirect href="/onboarding" />;
  if (summary.data?.arrival?.autoOpen)
    return <Redirect href={{ pathname: "/onboarding", params: { journey: "arrival" } }} />;
  // A link or notification opened before sign-in resumes here (spec 050, 16.4).
  return <HomeRedirect home={PERSONAS[persona].root} />;
}
