import { useOnboardingSummary } from "@academorix/api/react";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";

/*
 * Opens a journey before the home screen (spec 045 criteria 1.1, 4.1) when the summary says so:
 * a run created for a new account (sign-up starts both for the founder; 044's invite acceptance
 * starts the personal one) that hasn't been put off with "Finish later". The academy journey
 * goes first and is the founder's only one. Once per run per browser tab session, and only on the home route, so the member is never pinned in a loop;
 * the dashboard and Settings keep a resume entry either way.
 */

const SEEN = "academorix.console.onboarding.opened.";

function seen(runId: string): boolean {
  try {
    return window.sessionStorage.getItem(SEEN + runId) === "1";
  } catch {
    return false;
  }
}
function markSeen(runId: string) {
  try {
    window.sessionStorage.setItem(SEEN + runId, "1");
  } catch {
    /* blocked: the journey may open again next load, which is still correct */
  }
}

export function JourneyAutoOpen() {
  const summary = useOnboardingSummary();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const data = summary.data;

  useEffect(() => {
    // Only over the home screen: an explicit deep link (email, bookmark, new tab) stays put (CON-022).
    if (!data || pathname !== "/") return;
    const target =
      data.academy?.autoOpen && data.academy.runId
        ? { path: "/onboarding/academy", runId: data.academy.runId }
        : // The founder's preferences live inside the academy journey (one journey, owner asks
          // 2026-10-17): their personal run never opens as a second wizard.
          !data.academy?.runId && data.personal.autoOpen && data.personal.runId
          ? { path: "/onboarding/personal", runId: data.personal.runId }
          : null;
    if (!target || seen(target.runId)) return;
    markSeen(target.runId);
    void navigate(target.path, { replace: true });
  }, [data, navigate, pathname]);

  return null;
}
