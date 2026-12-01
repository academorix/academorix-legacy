/*
 * The console welcome tour's rules (pure, tested). The tour is the last part of a member's first
 * console session: it points at the three header controls a new person would otherwise miss
 * (the scope switcher, search, help). Language, appearance, notifications and the passkey / two-step
 * step are the personal journey's (`/onboarding/personal`, run and resumed by the server); this
 * tour comes after it and never repeats them.
 *
 * Whether the tour is done lives on the member's personal journey run: the `tour` step is
 * completed (the member saw it) or skipped (`tourDone` in `@academorix/domain`), written through
 * `useJourney`, so it follows them to every device. Never localStorage. The member's server-side
 * dismissals keep one id per tour step seen and the whole-tour id.
 *
 * Shown once per member (ACA-2646): opening the tour writes the whole-tour id to the member's
 * dismissals (settings, user scope) before the first step paints, so a reload, another page or another
 * device never opens it again, however it was left (finished, skipped, closed or the tab reloaded).
 */

export type TourStep = "scope" | "search" | "help";

export const TOUR_STEPS: readonly TourStep[] = ["scope", "search", "help"];
export const TOUR_DONE_KEY = "welcome:tour";
export const tourStepKey = (step: TourStep) => `welcome:tour:${step}`;
/** What opening the tour records on the member's dismissals: the whole-tour id, so it never opens twice. */
export const TOUR_SEEN_ON_OPEN = TOUR_DONE_KEY;

/** The scope step only exists when the header shows a scope switcher (two or more scopes). */
export function tourSteps(opts: { hasScopeSwitcher: boolean }): TourStep[] {
  return TOUR_STEPS.filter((s) => s !== "scope" || opts.hasScopeSwitcher);
}

/** Where the tour is for this member: finished, or the first step they have not seen. */
export function tourProgress(
  steps: readonly TourStep[],
  isDismissed: (id: string) => boolean,
): { done: boolean; index: number } {
  if (isDismissed(TOUR_DONE_KEY)) return { done: true, index: steps.length };
  const index = steps.findIndex((s) => !isDismissed(tourStepKey(s)));
  return index === -1 ? { done: true, index: steps.length } : { done: false, index };
}

/**
 * Whether the tour may open now: the member's dismissals have loaded, the tour is not done, the
 * personal / academy journey is not about to open (the tour follows it), no other modal is up, and
 * the header is wide enough to show the controls the tour points at.
 */
/**
 * Both reads the tour depends on have answered: the onboarding summary, and the platform tours Ops
 * manages. `platformPending` is TanStack's `isPending` (true until data or an error), so a failed
 * platform read settles fast and the app's own tour runs; only a tour still waiting never opens.
 */
export function readsSettled(s: { summaryLoaded: boolean; platformPending: boolean }): boolean {
  return s.summaryLoaded && !s.platformPending;
}

export function mayShowTour(s: {
  dismissalsReady: boolean;
  summaryReady: boolean;
  /** The personal run exists and has loaded (the tour never starts a run itself). */
  runReady: boolean;
  journeyPending: boolean;
  onOnboardingRoute: boolean;
  wide: boolean;
  modalOpen: boolean;
  done: boolean;
}): boolean {
  return (
    s.dismissalsReady &&
    s.summaryReady &&
    s.runReady &&
    !s.journeyPending &&
    !s.onOnboardingRoute &&
    s.wide &&
    !s.modalOpen &&
    !s.done
  );
}
