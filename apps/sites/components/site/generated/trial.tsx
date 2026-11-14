import { renderTrial, trialMetadata } from "../booking/trial";
import { bookingMatches, TRIAL_BASE } from "../booking/model";
import type { GeneratedPage } from "./types";

/*
 * The trial booking hand-off (`/trial`, `/trial/at/<place>`, `/trial/date/<key>`): generated when
 * the published document has a trials section and no page of its own at `/trial`. Drawn by
 * components/site/booking/trial.tsx from the live trial dates; it hands off to the academy's own
 * booking link and never collects a detail.
 */
export const trialPage: GeneratedPage = {
  kind: "trial",
  matches: (path, doc) => bookingMatches(path, doc, TRIAL_BASE, "trials"),
  needsLive: true,
  render: renderTrial,
  metadata: trialMetadata,
};
