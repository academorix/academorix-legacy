import { tenancy } from "~encore/clients";

/** Places left in a founding offer, or null (unknown, closed, or the count could not be read). Never invented. */
export async function placesLeftOf(offerKey: string): Promise<number | null> {
  try {
    return (await tenancy.foundingPlaces({ key: offerKey })).left;
  } catch {
    return null;
  }
}
