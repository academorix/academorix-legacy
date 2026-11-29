/*
 * workforce's venue reach (setting `workforce.rota.branchManagersSeeAll`): pure, no I/O, no Encore.
 * `authz.ts` `venueReach` feeds it the caller's permission check and the academy's venues, and
 * every rota endpoint asks it which venues a manager or viewer may touch. Exported signatures
 * (keep this block current):
 *
 *   type VenueReach              ReadonlySet<string> | null
 *                                null = every venue of the academy (and shifts with no venue link);
 *                                a Set = only those venue ids
 *   interface ReachVenue         { id: string; scopePath: string }
 *   computeVenueReach(input): VenueReach
 *       input = { branchManagersSeeAll: boolean; rootPath: string; venues: Iterable<ReachVenue>;
 *                 canAt: (scopePath: string) => boolean }
 *       - branchManagersSeeAll true  -> null (the permission held anywhere reaches everything)
 *       - false, and `canAt(rootPath)` (an academy-wide grant) -> null
 *       - false otherwise -> the ids of the venues whose scope path the caller holds the
 *         permission at (a venue with an empty scope path counts as the academy root)
 *   inReach(reach: VenueReach, venueId: string | null): boolean
 *       null reach reaches everything, a venue id must be in the set, and "no venue" (a clock
 *       event with no shift) is reached only with a null reach
 */

export type VenueReach = ReadonlySet<string> | null;

export interface ReachVenue {
  id: string;
  scopePath: string;
}

export function computeVenueReach(input: {
  branchManagersSeeAll: boolean;
  /** The academy root among the caller's granted paths ("" when there is none). */
  rootPath: string;
  venues: Iterable<ReachVenue>;
  /** Whether the caller holds the permission (any of the keys the endpoint accepts) at a path. */
  canAt: (scopePath: string) => boolean;
}): VenueReach {
  if (input.branchManagersSeeAll) return null;
  if (input.rootPath && input.canAt(input.rootPath)) return null;
  const ids = new Set<string>();
  for (const v of input.venues) {
    const path = v.scopePath || input.rootPath;
    if (path && input.canAt(path)) ids.add(v.id);
  }
  return ids;
}

/** Whether a venue (or, with null, "no venue") is inside the reach. */
export function inReach(reach: VenueReach, venueId: string | null): boolean {
  if (reach === null) return true;
  return venueId !== null && reach.has(venueId);
}
