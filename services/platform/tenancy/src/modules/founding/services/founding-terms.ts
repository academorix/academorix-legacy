import {
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_SETTING_KEYS,
  foundingOfferFromSettings,
  type FoundingOffer,
} from "@academorix/domain";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

/*
 * The Founding Academies offer's terms in force (ACA-2135): the Ops-global settings
 * `foundingOffer.*` (declared in ./settings.ts, defaults in @academorix/domain), read through the
 * settings service's platform values. Every grant, checkout, plan view and notice reads them here,
 * so changing a setting changes the offer without a deploy. Kept 60 seconds in process; when the
 * settings service can't answer, the last known terms (else the defaults) apply and a warning is
 * logged: the offer never switches off or becomes unbounded because a read failed.
 */

const TTL_MS = 60_000;
let cache: { at: number; terms: FoundingOffer } | null = null;
let forTest: FoundingOffer | null = null;

/** Test seam (`encore test` only): pin the terms, or `null` to read the settings again. */
export function overrideFoundingTerms(terms: FoundingOffer | null): void {
  forTest = terms;
  cache = null;
}

/** Forget the cached terms (a test that writes the settings reads them back at once). */
export function forgetFoundingTerms(): void {
  cache = null;
}

export async function foundingTerms(now = Date.now()): Promise<FoundingOffer> {
  if (forTest) return forTest;
  if (cache && now - cache.at < TTL_MS) return cache.terms;
  let terms: FoundingOffer;
  try {
    const r = await settings.platformValues({ keys: Object.values(FOUNDING_OFFER_SETTING_KEYS) });
    terms = foundingOfferFromSettings(r.values);
  } catch (e) {
    warn("founding offer terms unavailable; last known terms or the defaults apply", {
      error: e instanceof Error ? e.message : String(e),
    });
    terms = cache?.terms ?? FOUNDING_OFFER_DEFAULTS;
  }
  cache = { at: now, terms };
  return terms;
}
