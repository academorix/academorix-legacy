import { router } from "expo-router";
import { useEffect, useRef } from "react";

import { shouldPromptVerify } from "@/src/functions/first-run.function";
import { getFirstRunFlag } from "@/src/functions/first-run-store.function";
import { useSession } from "@/src/components/session/session";

/**
 * Once per app run, after sign-in: the soft "verify your email" screen when the server says the
 * address is unverified and it was not skipped in the last week (TASKLIST 5.8). Never blocks:
 * the sheet has "Skip for now". Mounted beside MemberConfigSync; renders nothing.
 */
export function FirstRunPrompts() {
  const { me, status } = useSession();
  const asked = useRef<string | null>(null);
  const userId = me?.user.id;
  const verified = me?.user.emailVerified;

  useEffect(() => {
    if (status !== "signedIn" || !userId || asked.current === userId) return;
    asked.current = userId;
    let live = true;
    void getFirstRunFlag("verifySkipped", userId).then((skippedAt) => {
      if (live && shouldPromptVerify({ emailVerified: verified, skippedAt, now: Date.now() }))
        // A beat after sign-in, so the home tab is already there behind the sheet.
        setTimeout(() => router.push("/verify-email"), 800);
    });
    return () => {
      live = false;
    };
  }, [status, userId, verified]);

  return null;
}
