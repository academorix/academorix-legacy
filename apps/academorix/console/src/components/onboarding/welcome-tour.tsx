import {
  useDismissals,
  useJourney,
  useOnboardingSummary,
  usePlatformGuides,
} from "@academorix/api/react";
import { TOUR_SKIPPED, tourDone, welcomeOverride } from "@academorix/domain";
import { useActiveScope } from "@academorix/tenancy";
import { Button } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud";
import { OPEN_HELP_EVENT, OPEN_PALETTE_EVENT, SHORTCUTS, ShortcutKbd } from "@/components/platform";
import { modalOverlayOpen } from "@/components/platform/overlay-open";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";
import { GuidePlayer } from "@/components/walkthroughs/guide-player";
import type { PlayerStep } from "@/components/walkthroughs/guide-player-model";

import { browserJourneyCache, journeyScope } from "./local-cache";
import {
  mayShowTour,
  readsSettled,
  tourProgress,
  tourStepKey,
  tourSteps,
  TOUR_DONE_KEY,
  TOUR_SEEN_ON_OPEN,
  type TourStep,
} from "./welcome-tour-model";

/*
 * The console welcome tour: after the personal journey, a short, skippable walk past the three
 * header controls a new member would miss. Resumes at the first step not seen, is shown once per
 * member (opening it records it on their settings, so a reload never shows it again) and never opens
 * over another dialog. It is the personal journey's `tour` step: for a
 * member who has not met it inside the journey (their run finished before the step existed, or
 * the app finished the run) it records the step through `useJourney`, so the server's run, not
 * this browser, says it is done. Step-by-step resume uses the member's server-side dismissals.
 */

/** Any open drawer, sheet or modal holds the tour back (ACA-2188). */
const modalOpen = () => modalOverlayOpen();

/** Each step's header control (guide anchors, platform/guide-anchor.tsx). */
const TOUR_ANCHOR: Record<TourStep, string> = {
  scope: "header.scopeSwitcher",
  search: "header.search",
  help: "header.help",
};

export function WelcomeTour() {
  const t = useT();
  const dismissals = useDismissals();
  const summary = useOnboardingSummary();
  const { me } = useConsoleSession();
  const { options } = useActiveScope();
  const { pathname } = useLocation();
  const wide = useMediaQuery("(min-width: 1024px)");
  const v2 = useShellV2();
  const { locale } = useI18n();
  // The welcome tour Ops manages (`welcome.console`): it can switch the tour off, reword a step and
  // take a step out. The tour waits for the answer (so an Off tour never flashes); an error, or no
  // record, leaves the app's own tour. Not gated by the walkthroughs flag: the welcome tour is onboarding.
  const platform = usePlatformGuides("console");
  const platformTours = platform.data?.tours;
  const override = useMemo(
    () => welcomeOverride(platformTours, { app: "console", locale }),
    [platformTours, locale],
  );
  const steps = tourSteps({ hasScopeSwitcher: options.length >= 2 }).filter(
    (s) => !override || override.steps.length === 0 || override.steps.includes(s),
  );
  const progress = tourProgress(steps, dismissals.isDismissed);
  const [index, setIndex] = useState<number | null>(null);

  const data = summary.data;
  // The journey run is the record: read it only once the server says the member has one.
  const journey = useJourney("personal", {
    surface: "console",
    cache: browserJourneyCache,
    scope: journeyScope(me?.activeTenantId, me?.user.id),
    enabled: data?.personal.runId != null,
  });
  const legacyDone = dismissals.isDismissed(TOUR_DONE_KEY);
  const allowed = mayShowTour({
    dismissalsReady: dismissals.ready,
    summaryReady: readsSettled({
      summaryLoaded: data !== undefined,
      platformPending: platform.isPending,
    }),
    runReady: journey.run?.runId != null,
    journeyPending: Boolean(data?.academy?.autoOpen || data?.personal.autoOpen),
    onOnboardingRoute: pathname.startsWith("/onboarding"),
    wide,
    modalOpen: false,
    done: progress.done || legacyDone || tourDone(journey.run) || override?.enabled === false,
  });

  // Open a moment after the page settles, and only if nothing else is on top. Opening it is seeing
  // it: the member's dismissals (settings, user scope) record it at once, so it shows once per member.
  const { dismiss } = dismissals;
  useEffect(() => {
    if (!allowed || index !== null) return;
    const id = window.setTimeout(() => {
      if (modalOpen()) return;
      setIndex(progress.index);
      void dismiss(TOUR_SEEN_ON_OPEN);
    }, 1200);
    return () => window.clearTimeout(id);
  }, [allowed, index, progress.index, dismiss]);

  if (index === null || steps.length === 0) return null;

  // Closing part-way is a skip; reaching the end (or trying a control) records the tour as seen.
  const record = (seen: boolean) => {
    setIndex(null);
    void (seen
      ? journey.complete("tour", { shown: true, steps: steps.length })
      : journey.run?.completed.includes("tour")
        ? journey.complete("tour", TOUR_SKIPPED)
        : journey.skip("tour"));
  };
  const tryIt = (event: string) => {
    record(true);
    window.setTimeout(() => window.dispatchEvent(new Event(event)), 150);
  };

  // The one guide player: each step spotlights its header control (a centred bubble when the
  // control isn't on screen), Back / Next / Skip, announced to screen readers.
  const guide: PlayerStep[] = steps.map((s) => ({
    kind: "spotlight",
    path: null,
    anchor: TOUR_ANCHOR[s],
    title: override?.words.get(s)?.title ?? t.dynamic(`console.welcome.${s}.title`, ""),
    body: override?.words.get(s)?.body ?? t.dynamic(`console.welcome.${s}.body`, ""),
  }));
  return (
    <GuidePlayer
      extra={(i) => {
        const s = steps[i];
        // New shell: one set of controls (Back, Skip, Next). The search step's words end "Open it
        // with:", so its key caps always show and are read out (ACA-2627); the "Try it" buttons
        // were a second set and are gone.
        if (v2)
          return s === "search" ? (
            <ShortcutKbd always decorative={false} shortcut={SHORTCUTS.palette} />
          ) : null;
        if (s === "search")
          return (
            <>
              <ShortcutKbd always decorative={false} shortcut={SHORTCUTS.palette} />
              <Button size="sm" variant="ghost" onPress={() => tryIt(OPEN_PALETTE_EVENT)}>
                {t("console.welcome.search.try")}
              </Button>
            </>
          );
        if (s === "help")
          return (
            <Button size="sm" variant="ghost" onPress={() => tryIt(OPEN_HELP_EVENT)}>
              {t("console.welcome.help.try")}
            </Button>
          );
        return null;
      }}
      labels={{
        back: t("console.welcome.back"),
        next: t("console.welcome.next"),
        done: t("console.welcome.done"),
        later: t("console.welcome.skip"),
        progress: (n, total) => t("console.welcome.progress", { n, total }),
      }}
      startIndex={Math.min(index, steps.length - 1)}
      steps={guide}
      testId="welcome-tour"
      onEnd={(how, at) => {
        if (how === "done") {
          void dismissals.dismiss(tourStepKey(steps[at] ?? steps[steps.length - 1]!));
          record(true);
        } else record(false);
      }}
      onStep={(to, from) => {
        if (to > from) void dismissals.dismiss(tourStepKey(steps[from]!));
      }}
    />
  );
}
