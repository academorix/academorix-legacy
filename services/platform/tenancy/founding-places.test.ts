import { foundingOffer } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { offerNow } from "./founding-grants";

/*
 * `foundingPlaces` (internal): the count the website's `{placesLeft}` and public catalogue show. A
 * count only (no academy, invite or person); null when the offer is unknown or closed, never a guess.
 */

describe("foundingPlaces", () => {
  it("answers the cap, what is held and what is left, from the same count the cap uses", async () => {
    const offer = foundingOffer("founding_2026")!;
    const r = await tenancy.foundingPlaces({ key: "founding_2026" });
    expect(Object.keys(r).sort()).toEqual(["held", "key", "left", "maxGrants", "open"]);
    expect(r.maxGrants).toBe(offer.maxGrants);
    expect(r.open).toBe(offerNow().getTime() <= new Date(offer.grantableUntil).getTime());
    expect(r.held).toBeGreaterThanOrEqual(0);
    if (r.open) expect(r.left).toBe(Math.max(0, offer.maxGrants - r.held!));
    else expect(r.left).toBeNull();
  });

  it("an unknown offer has no number at all", async () => {
    expect(await tenancy.foundingPlaces({ key: "founding_1999" })).toEqual({
      key: "founding_1999",
      maxGrants: null,
      held: null,
      left: null,
      open: false,
    });
  });
});
