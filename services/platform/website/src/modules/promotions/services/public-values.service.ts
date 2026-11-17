// Academorix file contract:
// Purpose: Asks tenancy how many places are left in a founding offer and answers null when it cannot be read.
// Boundary: what public-values.service declares and nothing the rest of the promotions module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { tenancy } from "~encore/clients";

/** Places left in a founding offer, or null (unknown, closed, or the count could not be read). Never invented. */
export async function placesLeftOf(offerKey: string): Promise<number | null> {
  try {
    return (await tenancy.foundingPlaces({ key: offerKey })).left;
  } catch {
    return null;
  }
}
