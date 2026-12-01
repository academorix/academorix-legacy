import { info } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { athleteUpdated, type AthleteUpdatedV1 } from "../../../../../people/src/infra/topics";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { stopBoostsShowing } from "./boost-core";

/*
 * Boost's advert pictures follow the families' photo consent at once (ACA-1521). An advert may
 * show an athlete only while their photo consent covers advertising (people's photo answer, the
 * Consent Centre's Photo yes and its Marketing yes). When one of them is taken back, or the athlete
 * is archived, every advert whose picture tags that athlete is paused on Meta and the boost records
 * `consent_withdrawn`; it runs again only once every tagged athlete is covered again (resume checks).
 * The hourly check (`syncTenantBoosts`) catches anything an event missed.
 */

/** `safety.consent-changed`: a Consent Centre Photo or Marketing "no" pauses the adverts showing the athlete. */
export async function onBoostConsentChanged(msg: ConsentChangedV1): Promise<{ stopped: number }> {
  if (msg.version !== 1 || (msg.kind !== "photo" && msg.kind !== "marketing") || msg.granted)
    return { stopped: 0 };
  return { stopped: await stopBoostsShowing(msg.tenantId, msg.athleteId) };
}

/** `people.athlete-updated`: people's photo answer turned no, or the athlete was archived. */
export async function onBoostAthleteUpdated(msg: AthleteUpdatedV1): Promise<{ stopped: number }> {
  if (msg.version !== 1 || (msg.photoConsent && msg.status !== "archived")) return { stopped: 0 };
  return { stopped: await stopBoostsShowing(msg.tenantId, msg.athleteId) };
}

export const _boostConsent = new Subscription(consentChanged, "marketing-boost-consent", {
  handler: async (m) => {
    const r = await onBoostConsentChanged(m);
    if (r.stopped) info("boost: adverts paused after a consent was taken back", r);
  },
});

export const _boostAthletes = new Subscription(athleteUpdated, "marketing-boost-athletes", {
  handler: async (m) => {
    const r = await onBoostAthleteUpdated(m);
    if (r.stopped) info("boost: adverts paused after an athlete stopped being shown", r);
  },
});
