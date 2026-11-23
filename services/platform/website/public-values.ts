import { FOUNDING_OFFER_DEFAULTS, type FoundingOffer } from "@academorix/domain";
import { tenancy } from "~encore/clients";

/** Places left in a founding offer, or null (unknown, or the count could not be read). Never invented. */
export async function placesLeftOf(offerKey: string): Promise<number | null> {
  return (await foundingLive(offerKey))?.left ?? null;
}

/**
 * The founding offer's live facts (ACA-2135): places left and the terms in force (Ops-global
 * settings), or null when tenancy could not answer (the site then shows no number and the book's
 * terms).
 */
export async function foundingLive(
  offerKey: string,
): Promise<{ left: number | null; terms: FoundingOffer | null } | null> {
  try {
    const r = await tenancy.foundingPlaces({ key: offerKey });
    return {
      left: r.left,
      terms:
        r.terms && r.maxGrants !== null
          ? {
              ...FOUNDING_OFFER_DEFAULTS,
              plan: r.terms.plan as FoundingOffer["plan"],
              lockMonths: r.terms.freeMonths,
              monthlyPriceMinor: r.terms.monthlyPriceMinor,
              noticeDays: r.terms.noticeDays,
              maxGrants: r.maxGrants,
            }
          : null,
    };
  } catch {
    return null;
  }
}
