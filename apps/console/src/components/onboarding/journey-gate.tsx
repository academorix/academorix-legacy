import { useOnboardingSummary } from "@academorix/api/react";
import { autoOpenTarget } from "@academorix/domain";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";

/*
 * Opens a journey before the home screen (spec 045 criteria 1.1, 4.1) when the summary says so:
 * a run created for a new account (sign-up starts both for the founder; 044's invite acceptance
 * starts the personal one) that hasn't been put off with "Finish later". The academy journey
 * goes first and is the founder's only one. Once per run per browser tab session, so the member is never pinned in a loop;
 * the dashboard and Settings keep a resume entry either way. The rule itself is `autoOpenTarget`
 * (domain). A run counts as opened when its journey route mounts (`markJourneyOpened`, called by the
 * runner), however the person got there (sign-up goes straight in), so a person who leaves on
 * purpose is not sent back.
 */

const SEEN = "academorix.console.onboarding.opened.";

function seen(runId: string): boolean {
  try {
    return window.sessionStorage.getItem(SEEN + runId) === "1";
  } catch {
    return false;
  }
}
/** Record that the person has been shown this run's journey in this tab. */
export function markJourneyOpened(runId: string) {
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
    const target = autoOpenTarget(data, pathname, seen);
    if (!target) return;
    markJourneyOpened(target.runId);
    void navigate(target.path, { replace: true });
  }, [data, navigate, pathname]);

  return null;
}
