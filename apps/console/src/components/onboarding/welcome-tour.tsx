import { useDismissals, useJourney, useOnboardingSummary } from "@academorix/api/react";
import { TOUR_SKIPPED, tourDone } from "@academorix/domain";
import { useActiveScope } from "@academorix/tenancy";
import { ChevronLeft, ChevronRight, CircleQuestion, Magnifier, MapPin } from "@gravity-ui/icons";
import { Button, Modal } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { OPEN_HELP_EVENT, OPEN_PALETTE_EVENT, SHORTCUTS, ShortcutKbd } from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

import { browserJourneyCache, journeyScope } from "./local-cache";
import {
  mayShowTour,
  tourProgress,
  tourStepKey,
  tourSteps,
  TOUR_DONE_KEY,
  type TourStep,
} from "./welcome-tour-model";

/*
 * The console welcome tour: after the personal journey, a short, skippable walk past the three
 * header controls a new member would miss. Resumes at the first step not seen, is shown once per
 * member and never opens over another dialog. It is the personal journey's `tour` step: for a
 * member who has not met it inside the journey (their run finished before the step existed, or
 * the app finished the run) it records the step through `useJourney`, so the server's run, not
 * this browser, says it is done. Step-by-step resume uses the member's server-side dismissals.
 */

const modalOpen = () =>
  document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]') !== null;

const ICON: Record<TourStep, ReactNode> = {
  scope: <MapPin aria-hidden className="size-8" />,
  search: <Magnifier aria-hidden className="size-8" />,
  help: <CircleQuestion aria-hidden className="size-8" />,
};

export function WelcomeTour() {
  const t = useT();
  const dismissals = useDismissals();
  const summary = useOnboardingSummary();
  const { me } = useConsoleSession();
  const { options } = useActiveScope();
  const { pathname } = useLocation();
  const wide = useMediaQuery("(min-width: 1024px)");
  const steps = tourSteps({ hasScopeSwitcher: options.length >= 2 });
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
    summaryReady: data !== undefined,
    runReady: journey.run?.runId != null,
    journeyPending: Boolean(data?.academy?.autoOpen || data?.personal.autoOpen),
    onOnboardingRoute: pathname.startsWith("/onboarding"),
    wide,
    modalOpen: false,
    done: progress.done || legacyDone || tourDone(journey.run),
  });

  // Open a moment after the page settles, and only if nothing else is on top.
  useEffect(() => {
    if (!allowed || index !== null) return;
    const id = window.setTimeout(() => {
      if (!modalOpen()) setIndex(progress.index);
    }, 1200);
    return () => window.clearTimeout(id);
  }, [allowed, index, progress.index]);

  if (index === null || steps.length === 0) return null;
  const step = steps[Math.min(index, steps.length - 1)]!;
  const last = index >= steps.length - 1;

  // Closing part-way is a skip; reaching the end (or trying a control) records the tour as seen.
  const record = (seen: boolean) => {
    setIndex(null);
    void (seen
      ? journey.complete("tour", { shown: true, steps: steps.length })
      : journey.run?.completed.includes("tour")
        ? journey.complete("tour", TOUR_SKIPPED)
        : journey.skip("tour"));
  };
  const finish = () => record(false);
  const next = () => {
    void dismissals.dismiss(tourStepKey(step));
    if (last) record(true);
    else setIndex(index + 1);
  };
  const tryIt = (event: string) => {
    record(true);
    window.setTimeout(() => window.dispatchEvent(new Event(event)), 150);
  };

  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(open) => {
        if (!open) finish();
      }}
    >
      <Modal.Container size="md">
        <Modal.Dialog aria-label={t("console.welcome.label")} data-testid="welcome-tour">
          <Modal.Header className="flex w-full items-center gap-3">
            <div aria-hidden className="flex flex-1 gap-1">
              {steps.map((s, i) => (
                <span
                  key={s}
                  className={`h-1 flex-1 rounded-full ${i <= index ? "bg-mark" : "bg-separator"}`}
                />
              ))}
            </div>
            <span className="type-small shrink-0 text-muted tabular-nums">
              {t("console.welcome.progress", { n: index + 1, total: steps.length })}
            </span>
            <Button size="sm" variant="ghost" onPress={finish}>
              {t("console.welcome.skip")}
            </Button>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-5">
            <div
              aria-hidden
              className="grid aspect-[16/7] place-items-center rounded-2xl bg-surface-secondary text-mark"
            >
              {ICON[step]}
            </div>
            <div className="space-y-2" role="group">
              <h2 className="type-title text-xl">
                {t.dynamic(`console.welcome.${step}.title`, "")}
              </h2>
              <p className="text-muted">{t.dynamic(`console.welcome.${step}.body`, "")}</p>
              {step === "search" ? (
                <p className="type-small flex items-center gap-2 text-muted">
                  <ShortcutKbd shortcut={SHORTCUTS.palette} />
                </p>
              ) : null}
            </div>
          </Modal.Body>
          <Modal.Footer className="flex-wrap justify-between gap-2">
            <Button
              isDisabled={index === 0}
              size="sm"
              variant="secondary"
              onPress={() => setIndex(Math.max(0, index - 1))}
            >
              <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.welcome.back")}
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              {step === "search" ? (
                <Button size="sm" variant="ghost" onPress={() => tryIt(OPEN_PALETTE_EVENT)}>
                  {t("console.welcome.search.try")}
                </Button>
              ) : null}
              {step === "help" ? (
                <Button size="sm" variant="ghost" onPress={() => tryIt(OPEN_HELP_EVENT)}>
                  {t("console.welcome.help.try")}
                </Button>
              ) : null}
              <Button size="sm" variant="primary" onPress={next}>
                {last ? t("console.welcome.done") : t("console.welcome.next")}
                {last ? null : <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />}
              </Button>
            </div>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
