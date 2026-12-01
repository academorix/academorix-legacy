import { scheduling } from "~encore/clients";

import type { GeoPoint } from "./rules.function";

/*
 * The academy's venues and time zone, read from scheduling's internal `occupancy` (the same call
 * facilities and the front desk use: a venue is a scheduling resource of kind `venue`). Called
 * with the request's own AuthData, so it answers for the caller's academy only. A venue's pin is
 * the resource's `location` (null when none is set: the clock then records `no_venue_pin`).
 *
 * Exported signatures (keep this block current):
 *   interface VenueInfo { id: string; name: string; scopePath: string; pin: GeoPoint | null }
 *   interface AcademyInfo { timeZone: string; venues: Map<string, VenueInfo> }
 *   readAcademy(): Promise<AcademyInfo>
 *   academyTimeZone(): Promise<string>
 *   venuePin(venueId: string): Promise<{ found: boolean; pin: GeoPoint | null }>
 */

export interface VenueInfo {
  id: string;
  name: string;
  scopePath: string;
  pin: GeoPoint | null;
}

export interface AcademyInfo {
  timeZone: string;
  venues: Map<string, VenueInfo>;
}

const MINUTE = 60_000;

/** One read of scheduling: the academy's zone and every venue with its pin. */
export async function readAcademy(): Promise<AcademyInfo> {
  const now = Date.now();
  const occ = await scheduling.occupancy({
    from: new Date(now).toISOString(),
    to: new Date(now + MINUTE).toISOString(),
  });
  const venues = new Map<string, VenueInfo>();
  for (const r of occ.resources)
    if (r.kind === "venue")
      venues.set(r.id, {
        id: r.id,
        name: r.name,
        scopePath: r.scopePath,
        pin:
          r.location && Number.isFinite(r.location.lat) && Number.isFinite(r.location.lng)
            ? { lat: r.location.lat, lng: r.location.lng }
            : null,
      });
  return { timeZone: occ.timeZone, venues };
}

/** The academy's IANA time zone (scheduling's calendar). */
export async function academyTimeZone(): Promise<string> {
  return (await readAcademy()).timeZone;
}

/** A venue's pin: `found` is false when the id is no venue of this academy. */
export async function venuePin(venueId: string): Promise<{ found: boolean; pin: GeoPoint | null }> {
  const v = (await readAcademy()).venues.get(venueId);
  return { found: v !== undefined, pin: v?.pin ?? null };
}
