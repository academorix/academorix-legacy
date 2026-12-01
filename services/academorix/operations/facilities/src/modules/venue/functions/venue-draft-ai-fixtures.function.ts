/*
 * Venue in 3D, wave 2 (E5): the lab's two venues, each described the way a manager would say it, one paragraph
 * each. They are the input of the T6 test (a real model, later: describe it, then compare with the sample) and
 * of the endpoint test here (a fake model). What a good draft contains is in `expected`: the kinds that must
 * appear and their counts, and the sizes the text states (so those are never "guessed"). Places only: no person,
 * no booking, no name of anyone.
 */

export interface DescribedVenue {
  key: "downtown" | "marina";
  /** The sample in `@academorix/venue-geometry` this paragraph describes. */
  sample: "downtown" | "marina";
  text: string;
  plotHint: { width: number; depth: number };
  expected: {
    buildings: number;
    /** Kind key -> how many spaces of that kind. */
    kinds: Record<string, number>;
    /** Sizes the text states, "space name": [width, depth] in metres. */
    stated: Record<string, [number, number]>;
    /** Levels of the building with the most levels. */
    levels: number;
  };
}

export const DOWNTOWN_DESCRIPTION =
  "Downtown Sports Park sits on a plot of 120 by 80 metres with a boundary wall and a public road along the bottom edge. " +
  "On the left there is a full football pitch of 60 by 40 metres that can also be booked as two half pitches, " +
  "and below it a futsal pitch of 40 by 20 metres, with two padel courts next to the futsal pitch. " +
  "On the right of the pitch there is an outdoor basketball court, 32 by 19 metres, and under it a tennis court. " +
  "Three buildings stand on the east side: a small dojo with a mat hall at the top right corner, " +
  "a pool hall of 30 by 18 metres with a 25 metre pool and six lanes, and a reception building beside it. " +
  "Along the bottom there is a pickup zone for parents, 45 metres long. The main gate is on the bottom edge near the pickup zone.";

export const MARINA_DESCRIPTION =
  "Marina Aquatics Centre is a single three-level building of 50 by 30 metres on a plot of 100 by 70 metres. " +
  "The ground level has the pool hall with a 25 metre pool, 32 by 30 metres, then reception and the changing rooms beside it. " +
  "The first level has two studios above reception and the changing rooms, and a viewing gallery above the pool hall " +
  "that looks down onto the water. The top level has a fitness room across the whole east wing " +
  "and a padel court on the roof, 20 by 10 metres. The main gate is on the south edge of the plot.";

export const DESCRIBED_VENUES: DescribedVenue[] = [
  {
    key: "downtown",
    sample: "downtown",
    text: DOWNTOWN_DESCRIPTION,
    plotHint: { width: 120, depth: 80 },
    expected: {
      buildings: 3,
      kinds: {
        football: 1,
        part: 2,
        futsal: 1,
        padel: 2,
        basketball: 1,
        tennis: 1,
        "mat-hall": 1,
        "pool-hall": 1,
        reception: 1,
        pickup: 1,
      },
      stated: {
        "Pitch 1": [60, 40],
        "Pitch 2": [40, 20],
        "Basketball court": [32, 19],
        Pool: [30, 18],
        "Pickup zone": [45, 9],
      },
      levels: 1,
    },
  },
  {
    key: "marina",
    sample: "marina",
    text: MARINA_DESCRIPTION,
    plotHint: { width: 100, depth: 70 },
    expected: {
      buildings: 1,
      kinds: {
        "pool-hall": 1,
        reception: 1,
        changing: 1,
        studio: 2,
        gallery: 1,
        fitness: 1,
        padel: 1,
      },
      stated: {
        "Pool hall": [32, 30],
        "Roof padel court": [20, 10],
      },
      levels: 3,
    },
  },
];
