import { bookingMatches, bookingView, hasPage, sectionsOf, TRIAL_BASE } from "../booking/model";
import { renderTrial, trialMetadata } from "../booking/trial";
import { formStep } from "../booking-forms/model";
import { TrialForms } from "../booking-forms/trial";
import type { GeneratedPage } from "./types";

/*
 * The trial booking (`/trial`, `/trial/when`, `/trial/details`, `/trial/confirm`, `/trial/done`;
 * canvas SiteTrialBook and its code, instant, challenge and done boards): generated when the
 * published document has a trials section and no page of its own at `/trial`. With the academy's
 * forms on (marketing `GET /sites/forms/config`), the four steps and a code of
 * src/components/site/booking-forms/trial.tsx; otherwise, and for `/trial/at/<place>` and
 * `/trial/date/<key>`, the hand-off to the academy's own booking link (booking/trial.tsx).
 */
export const trialPage: GeneratedPage = {
  kind: "trial",
  matches: (path, doc) =>
    bookingMatches(path, doc, TRIAL_BASE, "trials") ||
    (!!formStep(path, TRIAL_BASE) && !hasPage(doc, TRIAL_BASE) && sectionsOf(doc, "trials").length > 0),
  needsLive: true,
  render: (input) => {
    const view = bookingView(input.path, TRIAL_BASE);
    if (view && view.view !== "list") return renderTrial(input);
    return <TrialForms input={input} />;
  },
  metadata: (input) => {
    const step = formStep(input.path, TRIAL_BASE);
    const base = trialMetadata({ ...input, path: step ? TRIAL_BASE : input.path });
    if (!base || !step || step === "start") return base;
    // The steps after the first are the family's own: never indexed, canonical to `/trial`.
    return { ...base, robots: { index: false, follow: false } };
  },
};
