import { useFamilyConsentStatus, useMySecurity, useOnboardingSummary } from "@academorix/api/react";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";

import { HomeRedirect } from "@/src/components/deep-link-runtime/deep-link-runtime";
import {
  FAMILY_CONSENT_ROUTE,
  familyConsentReadOnlySeen,
  needsFamilyConsentStep,
} from "@/src/functions/family-consent.function";
import { useFirstRunFlag } from "@/src/functions/first-run-store.function";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSession } from "@/src/components/session/session";
import { hasSeenWelcome } from "@/src/functions/welcome-store.function";

/**
 * Entry: signed out → sign-in; signed in → the active persona's tab set. A member whose personal
 * journey should open (a new account's run, not put off with "Finish later" — spec 045 1.1) goes
 * to it first, then the arrival journey (spec 057 §6.3); a member of two or more academies picks
 * one first, and one whose academy now requires a passkey or two-step verification enrols before
 * anything else. A member with several personas picks one once per academy on this device (spec 054
 * OD-2). A parent or guardian then gives the first-use family consent when the server says it
 * blocks (owner decision 27 Nov 2026). Finishing or putting a journey off returns here, and the summary then says home. If
 * the summary can't be read, home opens as usual.
 */
export default function Index() {
  const { status, persona, personaPicked, me } = useSession();
  const signedIn = status === "signedIn" && Boolean(persona);
  const summary = useOnboardingSummary(signedIn);
  const security = useMySecurity(signedIn);
  const familyConsent = useFamilyConsentStatus(signedIn);
  const academyPicked = useFirstRunFlag("academyPicked", signedIn ? me?.user.id : undefined);
  const [seen, setSeen] = useState<boolean | null>(null);
  useEffect(() => {
    void hasSeenWelcome().then(setSeen);
  }, []);

  if (!signedIn || !persona) {
    if (seen === null) return null; // reading the device flag
    return <Redirect href={seen ? "/sign-in" : "/welcome"} />;
  }
  // A platform operator suspended the academy (row 2.41): explain before anything else loads.
  if (me?.academySuspended) return <Redirect href="/suspended" />;
  // First run (spec 057 §6.3): academy pick → personal journey → arrival → home. Wait for the
  // summary and the device flag so nothing flashes before home.
  const multi = (me?.memberships.length ?? 0) >= 2;
  if (
    summary.isLoading ||
    security.isLoading ||
    familyConsent.isLoading ||
    (multi && academyPicked === undefined)
  )
    return null;
  if (multi && academyPicked === null)
    return <Redirect href={{ pathname: "/switch-academy", params: { firstRun: "1" } }} />;
  // The academy's factor rule is overdue (spec 044, 7.4): enrol before anything else opens.
  const s = security.data;
  // ACA-2764: a factor with no backup codes left still owes the codes.
  if (s?.enrolmentDue && ((s.passkeys === 0 && !s.totp) || s.backupCodesNeeded))
    return <Redirect href="/security/required" />;
  // Several personas and none remembered for this academy on this device: ask once (spec 054 OD-2).
  if (!personaPicked)
    return <Redirect href={{ pathname: "/switch-profile", params: { firstRun: "1" } }} />;
  // First-use family consent (owner decision 27 Nov 2026): a parent or guardian answers it before
  // the journeys and home, and again when its version changes. The server says when (`blocking`).
  if (needsFamilyConsentStep(familyConsent.data, "/", familyConsentReadOnlySeen()))
    return <Redirect href={FAMILY_CONSENT_ROUTE} />;
  if (summary.data?.personal.autoOpen) return <Redirect href="/onboarding" />;
  if (summary.data?.arrival?.autoOpen)
    return <Redirect href={{ pathname: "/onboarding", params: { journey: "arrival" } }} />;
  // A link or notification opened before sign-in resumes here (spec 050, 16.4).
  return <HomeRedirect home={PERSONAS[persona].root} />;
}
