import { api } from "encore.dev/api";
import { foundingOffer } from "@academorix/domain";

import { guard } from "../../lib/errors";
import { db } from "./db";
import { offerNow, offersHeld } from "./founding-grants";

/*
 * `POST /internal/tenancy/founding-places` — how many places a founding offer has left, for the
 * public website (website service: promotions' `{placesLeft}` and the public catalogue). Internal;
 * a count only, no academy, invite or person. Same count the cap uses (`offersHeld`: academies
 * holding the offer plus open, unexpired invites carrying it). `left` is null when the offer is
 * unknown or closed (past `grantableUntil`): the site must show no number then, never a guess.
 */
export interface FoundingPlaces {
  key: string;
  maxGrants: number | null;
  held: number | null;
  left: number | null;
  open: boolean;
}

export const foundingPlaces = api(
  { expose: false, method: "POST", path: "/internal/tenancy/founding-places" },
  async (req: { key: string }): Promise<FoundingPlaces> =>
    guard(async () => {
      const o = foundingOffer(req.key);
      if (!o) return { key: req.key, maxGrants: null, held: null, left: null, open: false };
      const open = offerNow().getTime() <= new Date(o.grantableUntil).getTime();
      const tx = await db.begin();
      let held: number;
      try {
        held = await offersHeld(tx, req.key);
      } finally {
        await tx.rollback();
      }
      return {
        key: req.key,
        maxGrants: o.maxGrants,
        held,
        left: open ? Math.max(0, o.maxGrants - held) : null,
        open,
      };
    }),
);
