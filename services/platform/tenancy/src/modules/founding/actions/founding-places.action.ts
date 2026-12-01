import { api } from "encore.dev/api";
import { foundingOffer } from "@academorix/domain";

import { coded, guard } from "#lib/errors";
import { db } from "../../../infra/database";
import { openDevSeedHere } from "../../../../../service-kit/seed/open-dev-seed";
import { offersHeld, setDevFoundingChoice } from "../services/founding-grants.service";
import { foundingTerms } from "../services/founding-terms.service";

/*
 * `POST /internal/tenancy/founding-places` — the founding offer's places and terms, for the public
 * website (website service: promotions' `{placesLeft}` and the public catalogue) and the operator's
 * screens (support: places used / places total). Internal; counts and the Ops-global terms only, no
 * academy, invite or person. Same count the grant check uses (`offersHeld`: academies holding the
 * offer plus open, unexpired invites carrying it). There is no closing date (ACA-2135): the offer is
 * `open` while places remain. `left` is null only for an unknown key: the site then shows no number.
 */
export interface FoundingPlaces {
  key: string;
  /** Places in total (`foundingOffer.places`); null for an unknown key. */
  maxGrants: number | null;
  /** Places used: academies holding the offer plus open invites carrying it. */
  held: number | null;
  left: number | null;
  /** True while a place remains. */
  open: boolean;
  /** The terms in force (Ops-global settings); null for an unknown key. */
  terms: {
    plan: string;
    freeMonths: number;
    monthlyPriceMinor: number;
    noticeDays: number;
  } | null;
}

export const foundingPlaces = api(
  { expose: false, method: "POST", path: "/internal/tenancy/founding-places" },
  async (req: { key: string }): Promise<FoundingPlaces> =>
    guard(async () => {
      const o = foundingOffer(req.key, await foundingTerms());
      if (!o)
        return { key: req.key, maxGrants: null, held: null, left: null, open: false, terms: null };
      const held = await offersHeld(db, req.key);
      const left = Math.max(0, o.maxGrants - held);
      return {
        key: req.key,
        maxGrants: o.maxGrants,
        held,
        left,
        open: left > 0,
        terms: {
          plan: o.plan,
          freeMonths: o.lockMonths,
          monthlyPriceMinor: o.monthlyPriceMinor,
          noticeDays: o.noticeDays,
        },
      };
    }),
);

/*
 * `POST /dev/tenancy/founding-choice` — LOCAL ONLY (`openDevSeedHere`, the one guard of the four
 * open tenancy seeds, lib/seed/open-dev-seed.ts; `not_found` in every deployed environment): which
 * path the next self-serve academy founded by `email` takes, whatever earlier runs left in the local
 * database: `founding: true` takes a founding place (12 months free on Pro), `false` gets the
 * standard 15-day trial as if the places were used up, `null` forgets the choice. Used once, per
 * address, in this process only; the Ops setting (`foundingOffer.places`) is never written. E2e
 * journey 01 runs both paths with it.
 */
export const devFoundingChoice = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/dev/tenancy/founding-choice",
    sensitive: true,
  },
  async (req: { email: string; founding: boolean | null }): Promise<{ ok: true }> =>
    guard(async () => {
      if (!openDevSeedHere()) throw coded.notFound("tenancy_not_found", "not found");
      setDevFoundingChoice(String(req.email ?? ""), req.founding === null ? null : !!req.founding);
      return { ok: true };
    }),
);
